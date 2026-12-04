/**
 * The scene SHELL of the Babylon view: engine, scene, camera, lights and floor, built once per canvas
 * and disposed once, plus the token colours they take. Nothing here depends on the props, so a scene
 * change never rebuilds the renderer. Lifted out of BabylonObjectViewport.tsx 2026-12-05: one canvas in,
 * one scene and camera out.
 *
 * TRAP: `applySceneColours` finds the sky light and the floor material BY NAME ('sky', 'floor-grid').
 * Both names are made in `createViewportScene` below, which is why the two live in one file.
 */
import {
  ArcRotateCamera,
  Color3,
  Color4,
  DirectionalLight,
  Engine,
  HemisphericLight,
  ImageProcessingConfiguration,
  MeshBuilder,
  Scene,
  Vector3,
} from '@babylonjs/core';
import { GridMaterial } from '@babylonjs/materials/grid';
import { angularSensibilityFor, attachDolly, attachOrbit, panningSensibilityFor } from './orbit';
import type { ViewportColours } from '../sceneColours';

const CAMERA = { position: new Vector3(70, 60, 90), fovDeg: 40, near: 0.5, far: 4000 } as const;

export interface ViewportScene {
  scene: Scene;
  camera: ArcRotateCamera;
  /** Stops the render loop and the resize watch, then disposes the scene and the engine. */
  dispose: () => void;
}

/** Builds the renderer for one canvas and starts its render loop. */
export function createViewportScene(canvas: HTMLCanvasElement): ViewportScene {
  const engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true });
  const scene = new Scene(engine);
  // THE ONE SETTING THAT MUST NOT CHANGE: right-handed, so this scene, the three.js scene, the
  // core and the Rust engine all share one frame. Left-handed would need every position, normal
  // and matrix mirrored in Z at this boundary (src/core/handedness.ts).
  scene.useRightHandedSystem = true;
  // r3f's <Canvas> turns ACES tone mapping on by default and Babylon has none by default, which
  // is why the first Babylon draft rendered the model as a flat white silhouette: the same three
  // lights that look right through ACES blow out without it. Matching the other view's exposure
  // is not a style choice here, it is the difference between "same app" and "different app".
  scene.imageProcessingConfiguration.toneMappingEnabled = true;
  scene.imageProcessingConfiguration.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;

  const camera = new ArcRotateCamera('view', 0, 0, 1, Vector3.Zero(), scene);
  camera.setPosition(CAMERA.position.clone());
  camera.fov = (CAMERA.fovDeg * Math.PI) / 180;
  camera.minZ = CAMERA.near;
  camera.maxZ = CAMERA.far;
  /*
   * The orbit is attached HERE and taken away by whichever gesture owns the pointer -- the
   * surface brush, Drag over, a rim drag -- each of which gives it back however its gesture ends.
   * That handover is the whole reason a drag paints instead of turning the view: three gets it
   * from r3f's event order, and here it is explicit.
   */
  attachOrbit(camera, canvas);
  /*
   * HOW THE VIEW MOVES IS `orbit.ts`'s, and every number there is drei's OrbitControls read out of
   * its source. Turning, panning and zooming are the gestures an operator makes a thousand times
   * a day; a view that turns seven times too far per pixel (Babylon's default) still works, still
   * looks right in a screenshot, and feels like a different app the moment anyone uses it.
   */
  camera.inertia = 0;
  camera.panningInertia = 0;
  const matchOrbitSpeed = () => {
    const perRadian = angularSensibilityFor(canvas.clientHeight);
    camera.angularSensibilityX = perRadian;
    camera.angularSensibilityY = perRadian;
  };
  matchOrbitSpeed();
  /*
   * The panning sensibility is a DISTANCE-dependent number here because three's pan is: it moves
   * the world by as much as a pixel covers at the target's depth, so a close model pans slowly
   * and a distant one quickly. Babylon takes one fixed number, so it is recomputed each frame --
   * the camera's radius is the only input that changes.
   */
  const matchPanSpeed = scene.onBeforeRenderObservable.add(() => {
    camera.panningSensibility = panningSensibilityFor(camera.radius, camera.fov, canvas.clientHeight);
  });
  /*
   * The wheel and the middle-drag dolly are `orbit.ts`'s too. Babylon's own wheel input is removed
   * first so the two cannot both answer; it is keyed by simple name, which is how it is reached.
   */
  const wheelInput = camera.inputs.attached['mousewheel'];
  if (wheelInput) camera.inputs.remove(wheelInput);
  const detachDolly = attachDolly(camera, canvas);

  new HemisphericLight('sky', new Vector3(0, 1, 0), scene).intensity = 1.3;
  const key = new DirectionalLight('key', new Vector3(-40, -80, -30).normalize(), scene);
  key.intensity = 1.4;
  const fill = new DirectionalLight('fill', new Vector3(50, -30, 40).normalize(), scene);
  fill.intensity = 0.45;

  /*
   * The floor. The three.js view uses drei's infinite shader grid; this is a large ground with
   * Babylon's GridMaterial, matched on the numbers that are visible rather than on the
   * implementation: a line every 5mm (`gridRatio`) and a heavier one every 25mm, which is
   * `majorUnitFrequency` 5 because 25 / 5 = 5.
   *
   * Not culled on the back face, because the app has a Bottom view that looks up at the plate
   * from underneath, and a one-sided floor would vanish exactly when the operator is checking
   * what touches it.
   *
   * shortcut: 1000mm square and no distance fade, where drei's grid is infinite and fades at
   * 400mm. At the framed camera the edge is well outside the view; revisit if a plate or a scene
   * ever gets big enough to show it.
   */
  const floor = MeshBuilder.CreateGround('floor', { width: 1000, height: 1000 }, scene);
  const grid = new GridMaterial('floor-grid', scene);
  grid.gridRatio = 5;
  grid.majorUnitFrequency = 5;
  grid.backFaceCulling = false;
  floor.material = grid;
  floor.isPickable = false;

  engine.runRenderLoop(() => scene.render());
  const onResize = () => {
    engine.resize();
    matchOrbitSpeed();
  };
  window.addEventListener('resize', onResize);
  const observer = new ResizeObserver(onResize);
  observer.observe(canvas);

  const dispose = () => {
    detachDolly();
    scene.onBeforeRenderObservable.remove(matchPanSpeed);
    observer.disconnect();
    window.removeEventListener('resize', onResize);
    engine.stopRenderLoop();
    scene.dispose();
    engine.dispose();
  };
  return { scene, camera, dispose };
}

/**
 * The lights and background take their colours from the same CSS tokens as the DOM, re-read
 * whenever a token changes, so a theme switch recolours this scene exactly as it does the other.
 */
export function applySceneColours(scene: Scene, colours: ViewportColours): void {
  scene.clearColor = Color4.FromHexString(`${colours.scene.background}ff`);
  const sky = scene.getLightByName('sky') as HemisphericLight | null;
  if (sky) {
    sky.diffuse = Color3.FromHexString(colours.scene.lightSky);
    sky.groundColor = Color3.FromHexString(colours.scene.lightGround);
  }
  const grid = scene.getMaterialByName('floor-grid') as GridMaterial | null;
  if (grid) {
    // `mainColor` is the floor between the lines, so it is the scene background: the grid has to
    // sit ON the background, not on a second surface a shade away from it.
    grid.mainColor = Color3.FromHexString(colours.scene.background);
    grid.lineColor = Color3.FromHexString(colours.scene.gridSection);
    // The minor lines are the lighter token; GridMaterial has one line colour and a visibility
    // for the minors, so the ratio is what carries the difference the two tokens describe.
    grid.minorUnitVisibility = 0.45;
  }
}
