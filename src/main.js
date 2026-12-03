import './style.css';
import { mountScene } from './controls.js';
import { createThreeRenderer } from './renderer-three.js';

mountScene(createThreeRenderer);
