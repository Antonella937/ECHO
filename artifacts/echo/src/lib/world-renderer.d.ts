import type {WorldPlace,WorldCity,WorldLight} from './world-model';
export function cityProject(x:number,y:number,z?:number):[number,number];
export function cityIllustration(world:WorldCity,light:WorldLight,places:WorldPlace[]):HTMLCanvasElement;
export function world3DScene(world:WorldCity,light:WorldLight,places:WorldPlace[]):{vertices:Float32Array;forms:string[];landmarks:string[];buildings:number};

export function cityPlaceAnchor(place:WorldPlace,raster?:boolean):[number,number];

export function baRiverY(x:number):number;
export const baBridges:readonly number[];
