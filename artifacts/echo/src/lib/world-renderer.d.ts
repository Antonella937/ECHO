import type {WorldPlace,WorldCity,WorldLight} from './world-model';
export function cityProject(x:number,y:number,z?:number):[number,number];
export function cityIllustration(world:WorldCity,light:WorldLight,places:WorldPlace[]):HTMLCanvasElement;
