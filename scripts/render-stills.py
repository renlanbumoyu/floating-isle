"""Regenerate the no-WebGL stills from the procedural scene with Node, NumPy and Pillow."""
import base64
import json
import subprocess
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
TIME = 1.65
DIMS = [(1440, 900, 'island-still.webp'), (585, 1266, 'island-still-mobile.webp')]


def scene_data():
    # Keep the geometry, camera framing and baked shadows in one source of truth.
    code = '''
      import { createRenderData, cameraUniforms, cloudsFor, fixedUniforms, shadowSize } from './src/render-data.js';
      import { add, frameFor, HOME_DIRECTION, HOME_TARGET, scale } from './src/island.js';
      const data = createRenderData();
      const time = Number(process.argv[1]);
      const frames = JSON.parse(process.argv[2]).map(([width, height]) => {
        const {distance,x,y} = frameFor(width,height);
        const cam = cameraUniforms({position:add(HOME_TARGET,scale(HOME_DIRECTION,distance)),target:HOME_TARGET,
          aspect:width/height,shift:[2*x,-2*y],pixelHeight:height});
        return {cam, clouds:cloudsFor(data.clouds,cam.uEye,cam.uForward,time)};
      });
      const parts=data.draws.filter(({shader})=>shader!=='sky'&&shader!=='cloud').map(d=>({
        ...d,attrs:Object.fromEntries(Object.entries(d.attrs).map(([k,v])=>[k,Array.from(v)]))}));
      console.log(JSON.stringify({parts,frames,shadowSize,fixedUniforms,shadow:Buffer.from(data.shadow).toString('base64')}));
    '''
    result = subprocess.check_output(['node', '--input-type=module', '-e', code, str(TIME), json.dumps(DIMS)], cwd=ROOT)
    return json.loads(result)


def v(x):
    return np.asarray(x, dtype=np.float32)


def mix(a, b, t):
    return a + (b - a) * t


def hue(a, b, t):
    return mix(v(a), v(b), np.asarray(t)[..., None])


def smooth(lo, hi, x):
    x = np.clip((x - lo) / (hi - lo), 0, 1)
    return x * x * (3 - 2 * x)


def dot(a, b):
    return np.sum(a * b, axis=-1)


def norm(x):
    return np.sqrt(dot(x, x))


def unit(x):
    return x / norm(x)[..., None]


def fract(x):
    return x - np.floor(x)


def hash3(x, y, z):
    x, y, z = fract(x * .1031 + .117), fract(y * .1031 + .117), fract(z * .1031 + .117)
    w = x * (y + 33.33) + y * (z + 33.33) + z * (x + 33.33)
    return fract((x + y + w * 2) * (z + w))


def noise(x, y, z):
    xi, yi, zi = np.floor(x), np.floor(y), np.floor(z)
    a, b, c = (f * f * (3 - 2 * f) for f in (x - xi, y - yi, z - zi))
    def layer(k):
        return mix(mix(hash3(xi, yi, k), hash3(xi + 1, yi, k), a),
                   mix(hash3(xi, yi + 1, k), hash3(xi + 1, yi + 1, k), a), b)
    return mix(layer(zi), layer(zi + 1), c)


def fbm(x, y, z):
    return .57 * noise(x, y, z) + .28 * noise(x*2.07+31, y*2.07+7, z*2.07+12) + .15 * noise(x*4.16-5, y*4.16-17, z*4.16-3)


class Still:
    def __init__(self, dim, frame, data):
        self.w, self.h = dim[:2]
        self.cam = {k: v(a) for k, a in frame['cam'].items()}
        self.frame = frame
        self.data = data
        self.eye = self.cam['uEye']
        self.right, self.up, self.forward = (self.cam[k] for k in ('uRight', 'uUp', 'uForward'))
        self.lens, self.shift = self.cam['uLens'], self.cam['uShift']
        self.sun, self.key, self.light_right, self.light_up = (v(data['fixedUniforms'][k]) for k in ('uSun', 'uKey', 'uLightRight', 'uLightUp'))
        self.light_res = data['shadowSize']
        depth = np.frombuffer(base64.b64decode(data['shadow']), dtype=np.uint8).reshape(self.light_res, self.light_res, 4)
        self.light_depth = (v(depth[:, :, 0]) * 256 + v(depth[:, :, 1])) / 65535
        ys, xs = np.indices((self.h, self.w), dtype=np.float32) + .5
        self.img = self.sky(self.rays(xs, ys))
        self.depth = np.full((self.h, self.w), np.inf, dtype=np.float32)

    def rays(self, x, y):
        dx = (x * 2 / self.w - 1 - self.shift[0]) * self.lens[0]
        dy = (1 - y * 2 / self.h - self.shift[1]) * self.lens[1]
        return unit(self.forward + dx[..., None] * self.right + dy[..., None] * self.up)

    def project(self, pos):
        off = pos - self.eye
        z = dot(off, self.forward)
        x = (.5 + .5 * (dot(off, self.right) / (z * self.lens[0]) + self.shift[0])) * self.w
        y = (.5 - .5 * (dot(off, self.up) / (z * self.lens[1]) + self.shift[1])) * self.h
        return x, y, z

    def sky(self, rays):
        x, y, z = rays.transpose(2, 0, 1)
        color = hue((.187,.176,.292),(.585,.334,.305),smooth(-.57,-.11,y))
        color = mix(color,v((.180,.189,.370)),smooth(-.09,.42,y)[...,None])
        color = mix(color,v((.055,.071,.160)),smooth(.18,.94,y)[...,None])
        sun = np.maximum(0, dot(rays, self.sun))
        color += sun[...,None]**11*v((.35,.175,.065)) + sun[...,None]**62*v((.43,.245,.119)) + sun[...,None]**325*v((.29,.154,.061))
        color = mix(color,v((1,.926,.704)),(1-smooth(.028,.032,norm(rays-self.sun)))[...,None])
        h = np.maximum(.024,y+.16)
        streak = fbm(x*1.1/h+2.2,z*4.5/h+3.1,y*4+TIME*.011+11)
        amount = smooth(-.15,-.04,y)*(1-smooth(.063,.46,y))*smooth(.48,.79,streak)
        color = mix(color,hue((.54,.49,.61),(.98,.69,.55),sun**8),amount[...,None]*.5)
        t = (-10.85-self.eye[1])/np.minimum(y,-.011)
        px = (self.eye[0]+x*t)*.15+TIME*.03
        pz = (self.eye[2]+z*t)*.15-TIME*.012
        py = -10.85*.21+3.5
        a = noise(px*.51,py*.51,pz*.51)
        tex = fbm(px+3.4*a,py,pz+2.1*a)
        light = smooth(.20,.77,tex+.16*(tex-noise(px-.33,py,pz-.25)))
        low = hue((.418,.418,.552),(.655,.499,.556),sun**5.5)
        high = hue((.727,.699,.799),(.944,.800,.748),sun**5.5)
        fade = smooth(.015,.115,-y)*(.84+.16*smooth(.24,.68,tex))
        return np.clip(mix(color,mix(low,high,light[...,None]),fade[...,None]),0,1)

    def bounds(self, x0, y0, x1, y1):
        x0, y0 = max(0, int(np.floor(x0))), max(0, int(np.floor(y0)))
        x1, y1 = min(self.w, int(np.ceil(x1))), min(self.h, int(np.ceil(y1)))
        if x1 <= x0 or y1 <= y0:
            return None
        ys, xs = np.ogrid[y0:y1, x0:x1]
        return (slice(y0,y1),slice(x0,x1)), v(xs)+.5, v(ys)+.5

    def shadow(self, p, n):
        x = np.clip(((dot(p,self.light_right)*.05+.5)*self.light_res).astype(int),1,self.light_res-2)
        y = np.clip(((dot(p,self.light_up)*.05+.5)*self.light_res).astype(int),1,self.light_res-2)
        d = dot(p,self.key)*.05+.5+mix(.009,.0035,max(0,dot(n,self.key)))
        return sum(v(d >= self.light_depth[y+dy,x+dx]) for dx,dy in [(0,0),(0,1),(0,-1),(1,0),(-1,0)])*.2

    def solid(self, p, tint, normal, emissive):
        if emissive == 1:
            return tint
        key = max(0,dot(normal,self.key))
        fill = max(0,dot(normal,unit(v((.26,.58,.76)))))
        light = v((.68,.69,.85)) + (normal[1]*.5+.5)*v((.24,.21,.12)) + fill*v((.055,.045,.087))
        col = tint*(light + (self.shadow(p,normal)*key)[...,None]*v((.30,.20,.10)))
        glow = np.exp(-1.27*norm((p-v((-.17,1.56,.52)))*v((1.18,1.69,1))))
        col += glow[...,None]*.17*v((1,.56,.22))*(.44+fill*.56)
        mist = (1-smooth(-8.5,-3,p[:,1]))*.17
        return np.clip(mix(mix(col,v((.51,.45,.58)),mist[...,None]),tint,emissive),0,1)

    def water(self, uv, tint):
        x, y = uv.T
        stretch = y/(.52+.62*y)
        steam = noise(x*32,stretch*3.65-TIME*1.9,13)
        wisp = noise(x*75,stretch*7.5-TIME*3.7,20)
        band = np.sin(x*112+np.sin(y*9.5-TIME*1.2)*.9)*.5+.5
        foam = smooth(.32,.85,.57*steam+.34*wisp+.12*band)
        rim = 1-smooth(.016,.115,x*(1-x))
        color = hue((.31,.53,.63),(.71,.85,.86),np.clip(foam+rim*.42,0,1))
        color = mix(mix(color,tint,.3),v((.91,.95,.94)),(1-smooth(0,.093,y)+smooth(.79,1,y)*.36)[...,None])
        return color, smooth(0,.045,x)*(1-smooth(.955,1,x))*(1-smooth(.82,1,y))*(.62+foam*.36)

    def mesh(self, part):
        attr = part['attrs']
        pos = v(attr['position']).reshape(-1,3,3)
        normal = v(attr['normal']).reshape(-1,3,3)[:,0]
        colors = v(attr['color']).reshape(-1,3,3)[:,0]
        water = part['key'] == 'falls'
        uv = v(attr['uv']).reshape(-1,3,2) if water else None
        xs, ys, zs = self.project(pos)
        front = np.ones(len(pos),dtype=bool) if water else dot(normal,self.eye-pos[:,0])>0
        visible = front & (zs.min(1)>.12) & (xs.min(1)<self.w) & (xs.max(1)>0) & (ys.min(1)<self.h) & (ys.max(1)>0)
        for i in np.flatnonzero(visible):
            x,y,z = xs[i],ys[i],zs[i]
            ax, bx, ay, by = x[1]-x[0], x[2]-x[0], y[1]-y[0], y[2]-y[0]
            det=ax*by-bx*ay
            if abs(det)<1e-5:
                continue
            b=self.bounds(x.min(),y.min(),x.max(),y.max())
            if b is None:
                continue
            block, gx, gy = b
            dx,dy = gx-x[0],gy-y[0]
            a,b = (dx*by-dy*bx)/det,(dy*ax-dx*ay)/det
            c=1-a-b
            q = c/z[0]+a/z[1]+b/z[2]
            hits=(np.minimum(np.minimum(a,b),c)>=-1e-5)&(q>0)&(q>1/self.depth[block])
            if not np.any(hits):
                continue
            depth=1/q[hits]
            weights=np.stack((c[hits]/z[0],a[hits]/z[1],b[hits]/z[2]),axis=-1)*depth[:,None]
            target=self.img[block]
            if water:
                col,alpha=self.water(weights@uv[i], colors[i])
                target[hits]=mix(target[hits],col,alpha[:,None])
            else:
                target[hits]=self.solid(weights@pos[i], colors[i], normal[i], part['emissive'])
                self.depth[block][hits]=depth

    def cloud(self, cloud):
        properties=cloud['uniforms']
        x,y,z=self.project(v(properties['uCenter']))
        if z<=.5:
            return
        w,h=v(properties['uSize'])*self.cam['uFocal']/(2*z)
        area=self.bounds(x-w,y-h,x+w,y+h)
        if area is None:
            return
        block,px,py=area
        p,q=(px-x)/w,(y-py)/h
        seed=properties['uSeed']
        a,b=p*3.3+TIME*.024,q*2.9
        storm=fbm(a,b,seed)
        field=np.full_like(storm,-2)
        for k in range(6):
            s,j=hash3(k,seed,1),hash3(k,seed,2)
            cx=-.72+k*.277
            cy=.28*np.cos(cx*2.21)+(j-.5)*.4-.14
            cx+=(s-.5)*.16
            field=np.maximum(field,1-np.sqrt(((p-cx)/(.24+s*.19))**2+((q-cy)/(.37+j*.38))**2))
        alpha=smooth(-.19,.27,field+(storm-.51)*.85)*(1-smooth(.77,1,np.abs(p)))*(1-smooth(.83,1,np.abs(q)))
        alpha*=properties['uOpacity']*(self.depth[block]>z)
        tex=noise(a*2.03+6.1,b*2.03+7.3,seed*2.03+14.8)
        diffuse=np.clip(smooth(-.70,.71,q+(storm-.5)*1.68)+(storm-fbm(a-.34,b+.41,seed))*.92+(tex-.5)*.12,0,1)
        warm=np.maximum(0,dot(self.rays(px,py),self.sun))**3.6
        base=hue((.395,.407,.555),(.646,.491,.576),warm)
        bright=hue((.807,.795,.893),(1,.883,.800),warm)
        color=mix(mix(base,bright,diffuse[...,None]),v((.822,.833,.887)),properties['uMist']*.58)
        self.img[block]=mix(self.img[block],color,alpha[...,None])

    def dots(self, part):
        for p,(seed,phase,kind,size) in zip(v(part['attrs']['position']).reshape(-1,3),v(part['attrs']['shape']).reshape(-1,4)):
            f=2*np.pi*seed
            age=fract(phase+TIME*(.12+seed*.027))
            if kind==0:
                p=p+v((age*1.13+np.sin(f+age*4)*age*.18,age*2,age*-.36+np.cos(f)*age*.37))
                size*=.37+age*1.36
                power=np.sin(age*np.pi)*.31
            elif kind==1:
                p=p+v((np.cos(f)*(.43+age),age*.48,np.sin(f)*(.25+.63*age)))
                size*=.72+age*1.4
                power=np.sin(age*np.pi)*.31
            elif kind==2:
                p=p+v((np.sin(f+TIME*.28)*.20,np.sin(f+TIME*.85)*.26,np.cos(f+TIME*.63)*.2))
                power=.22*(.24+.76*(np.sin(TIME*(.66+seed)+f)*.5+.5)**2)
            elif kind==3:
                power=.23
            else:
                p=p+v((np.sin(TIME*.16+seed*.2)*1.4,np.cos(f+TIME*.6)*.11,-np.sin(TIME*.16+seed*.2)*.68))
                age=np.sin(TIME*3.9+f)*.5+.5
                power=.64
            x,y,z=self.project(p)
            if z<=.12:
                continue
            r=np.clip(self.cam['uFocal']*size/max(1,z),1,96)/2
            area=self.bounds(x-r,y-r,x+r,y+r)
            if area is None:
                continue
            block,xs,ys=area
            px,py=(xs-x)/r,(ys-y)/r
            d=np.sqrt(px*px+py*py)
            if kind<2:
                col=(.68,.64,.68) if kind==0 else (.85,.89,.92)
                alpha=(1-smooth(.12 if kind==0 else .16,1,d))**2
            elif kind<4:
                col=(1,.79,.42)
                alpha=(np.exp(-d*4.6)-.01)*smooth(0,.2,1-d)
                if kind==2:
                    alpha=np.maximum(alpha,1-smooth(.03,.31,d))
            else:
                p2=np.stack(np.broadcast_arrays(np.abs(px),py),axis=-1)
                def segment(a,b):
                    delta=v(b)-a
                    return norm(p2-a-delta*np.clip(dot(p2-a,delta)/dot(delta,delta),0,1)[...,None])
                middle=(.4,-.16-age*.23)
                distance=np.minimum(segment((0,.06),middle),segment(middle,(.9,.1-age*.50)))
                col,alpha=(.25,.2,.28),1-smooth(.042,.145,distance)
            alpha=np.clip(alpha*power,0,1)*(self.depth[block]>z)
            self.img[block]=mix(self.img[block],v(col),alpha[...,None])

    def render(self, name):
        parts={part['key']:part for part in self.data['parts']}
        for part in parts.values():
            if not part['transparent']:
                self.mesh(part)
        falls=False
        depth=dot(v((5.7,-3.6,2.4))-self.eye,self.forward)
        for cloud in self.frame['clouds']:
            if not falls and cloud['distance']<depth:
                self.mesh(parts['falls'])
                falls=True
            self.cloud(cloud)
        if not falls:
            self.mesh(parts['falls'])
        self.dots(parts['particles'])
        grain=np.random.default_rng(47912).normal(0,.0019,(self.h,self.w,1))
        pixels=np.uint8(np.clip(self.img+grain,0,1)*255+.5)
        Image.fromarray(pixels).save(ROOT/'public'/name, quality=91, method=6)
        print(f'Wrote public/{name} ({self.w} × {self.h})',flush=True)


if __name__=='__main__':
    data=scene_data()
    for dim, frame in zip(DIMS, data['frames']):
        Still(dim,frame,data).render(dim[2])
