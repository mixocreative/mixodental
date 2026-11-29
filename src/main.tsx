import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './dental/editingMode';
import './workers/engineSource';
import App from './App';
import { AppBoundary, Stopped, type StopReason } from './AppBoundary';
import { typesReady } from './dentalTypes/typesReady';
import { detectLanguage, setLanguage } from './i18n';
import { startTheme } from './ui/theme';
import './fonts.css';
import './styles.css';
// Straight after styles.css, as when it was a section of it: the file list's own rules (src/items/items.css).
import './items/items.css';
import './styles/layout.css';
import './styles/theme.css';
// The theme is worn before the first render, so no frame is drawn in the wrong colours.
startTheme();

const root = createRoot(document.getElementById('root')!);

/**
 * Stand down the pre-module last resort (`index.html`).
 *
 * That banner exists for the case this file never runs at all - a bundle that fails to load or parse
 * on a browser below the declared floor - so the moment anything of ours renders, it has done its
 * job and must go. It is removed rather than hidden: `createRoot().render()` does NOT clear the
 * container's children in React 18, and a hidden element is one `hidden` attribute away from being
 * on screen under a working app.
 *
 * The timer goes too, or a slow-but-successful start would accuse itself after eight seconds.
 */
function bootDone(): void {
  clearTimeout((window as unknown as { __mixoBootTimer?: number }).__mixoBootTimer);
  document.getElementById('boot')?.remove();
}

/**
 * Show the stopped screen instead of the app.
 *
 * The language is set HERE and not left to `App`: these two paths render without `App` ever
 * mounting, and before this the one thing an unsupported device was told was nothing at all - in
 * English (`AppBoundary.tsx`, audit MIXO-04). `detectLanguage()` is what `App` itself uses, so the
 * happy path below is unchanged.
 */
function stop(reason: StopReason, detail?: string): void {
  bootDone();
  setLanguage(detectLanguage());
  root.render(<Stopped reason={reason} detail={detail} />);
}

/**
 * Is there a WebGL2 context to be had?
 *
 * Asked before anything mounts, because the alternative is what the audit found: the start screen
 * renders, "Any model" is pressed, `<Canvas>` throws, and React empties the page. The boundary would
 * now catch that - but being told after a click is worse than being told before one.
 *
 * A hardened browser can THROW here rather than return null, so the try matters.
 */
function hasWebGL2(): boolean {
  try {
    const probe = document.createElement('canvas').getContext('webgl2');
    if (!probe) return false;
    // Hand it straight back: browsers cap live contexts near sixteen and the deck already spends one.
    probe.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

if (!hasWebGL2()) {
  stop('no-webgl2');
} else {
  // Interactive maths (transforms, pick, brush) is synchronous Rust: the engine is ready before the
  // first render. A REJECTION used to end here unhandled, with nothing rendered and nothing said.
  void typesReady().then(
    () => {
      bootDone();
      root.render(<StrictMode><AppBoundary><App /></AppBoundary></StrictMode>);
    },
    (error: unknown) => {
      console.error('mixoDental: the geometry engine did not load:', error);
      stop('engine', message(error));
    },
  );
}
