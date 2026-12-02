import { resolve, type CommandId, type UiState } from '@mixo-geocore/editing/commands';
import type { EditGesture } from '@mixo-geocore/editing/gesture';
import type { SessionEvent } from '@mixo-geocore/editing/session';
import { settingLimits } from '@mixo-geocore/host/core/supports/settings';
import { t } from '../i18n';
import { kindText } from '../denture/kindText';
import { CommandButton } from './CommandButton';
import { KeyCaps } from './KeyCaps';
import { NumberField } from './NumberField';
import { RangeField } from './RangeField';
import { Segmented } from './Segmented';
import { Icon } from '../ui/Icon';

export type { EditGesture };

/** The edit bar's own actions, before Done. */
const EDIT_BAR_COMMANDS = ['edit.generate', 'edit.clearSelection', 'edit.deleteSelection'] as const;

/** Done: the registry's one exit, with its key as a cap. Both bars show it. */
export function DoneButton({ ui, run, secondary = false }: { ui: UiState; run: (id: CommandId) => void; secondary?: boolean }) {
  const done = resolve('mode.exit', ui);
  return <CommandButton command={secondary ? { ...done, role: 'secondary' } : done} run={run} className="edit-done">{done.shortcut && <> <kbd>{done.shortcut}</kbd></>}</CommandButton>;
}

/** What a click or drag does, on the badge. */
const BADGE = {
  add: 'Click the model to add supports',
  remove: 'Click a support to remove it',
  pick: 'Click supports to select',
  drag: 'Drag over supports to select',
  dragUnselect: 'Drag over supports to unselect',
} as const;

/**
 * Support Edit Mode's chrome over the viewport (Blender mixo.support_place): the red frame, the
 * badge saying what a click does, and the bar with the tools, the selection's actions and Done.
 */
export function EditBar({ gesture, unitName, ui, clickReach, send, run }: {
  gesture: EditGesture;
  unitName: string | undefined;
  ui: UiState;
  /** The active object's Click reach (the registry's setting.clickReach): its value and how to set it. */
  clickReach: { value: number; onChange: (value: number, edit?: string) => void };
  send: (event: SessionEvent) => void;
  run: (id: CommandId) => void;
}) {
  return <>
    <div className="edit-frame" aria-hidden="true" />
    <div className="edit-badge" role="status">
      <strong>{t('Support Edit Mode')}</strong><span>{unitName}</span>
      <b>{t(BADGE[gesture.kind === 'add' && gesture.remove ? 'remove' : gesture.kind === 'drag' && gesture.brush.mode === 'unselect' ? 'dragUnselect' : gesture.kind])}</b>
    </div>
    <div className="edit-bar">
      <EditTools gesture={gesture} ui={ui} clickReach={clickReach} send={send} run={run}><DoneButton ui={ui} run={run} /></EditTools>
    </div>
  </>;
}

/**
 * The tools of Support Edit Mode without its frame, badge or Done: the tool switch, how to select,
 * what a click does, the selection's actions. Dental Step 3 reuses them; `children` end the last row.
 */
export function EditTools({ gesture, ui, clickReach, send, run, children, engaged, onPickTool }: {
  /**
   * The tool in hand, or undefined where there is none yet: a dental step opens with nothing picked, the
   * way a drawing program does, and until one is picked the model is inert and a drag turns the view.
   */
  gesture: EditGesture | undefined;
  /** A dental step's panel: the one-column block (`PanelEditTools`) that names the tool in hand and what a click does. */
  engaged?: boolean;
  /** How picking a tool is sent. Default sets it; a dental step ARMS it as well. */
  onPickTool?: (tool: 'add' | 'select') => void;
  ui: UiState;
  clickReach: { value: number; onChange: (value: number, edit?: string) => void };
  send: (event: SessionEvent) => void;
  run: (id: CommandId) => void;
  children?: React.ReactNode;
}) {
  if (engaged) return <PanelEditTools gesture={gesture} ui={ui} clickReach={clickReach} send={send} run={run} onPickTool={onPickTool}>{children}</PanelEditTools>;
  return <>
    <div className="edit-row">
      <Segmented label={t('Edit tool')} value={gesture === undefined ? undefined : gesture.kind === 'add' ? 'add' : 'select'}
        onChange={(tool) => (onPickTool ? onPickTool(tool) : send({ type: 'setTool', tool }))} options={[
        { value: 'add', label: t('Add supports'), hint: 'Click the model to add a support; right-click or Ctrl+click a support to remove it' },
        { value: 'select', label: t('Select supports'), hint: 'Pick supports to delete several at once' },
      ]} />
      {gesture !== undefined && gesture.kind !== 'add' && <SelectStyleSwitch gesture={gesture} ui={ui} send={send} run={run} />}
    </div>
    {gesture !== undefined && gesture.kind === 'add' && <div className="edit-row">
      <Segmented label={t('What a click does')} value={ui.addAction} onChange={(action) => run(action === 'add' ? 'edit.add' : 'edit.remove')} options={(['edit.add', 'edit.remove'] as const).map((id) => {
        const { label, hint: text } = resolve(id, ui);
        return { value: id === 'edit.add' ? 'add' as const : 'remove' as const, label: t(label), hint: text };
      })} />
      <ClickReachField ui={ui} {...clickReach} />
    </div>}
    <div className="edit-row">
      {/* Selecting: Ctrl+click selects like a plain click, so only right-click removes. */}
      <span className="edit-hint"><kbd>{t('Right-click')}</kbd>{gesture?.kind === 'add' && <> / <kbd>Ctrl</kbd>+<kbd>{t('Click')}</kbd></>} {t('remove')}</span>
      <span className="edit-hint"><KeyCaps shortcut={resolve('history.undo', ui).shortcut!} /> {t('undo')}</span>
      {ui.customisedActive > 0 && <span className="edit-hint">{t('Supports with their own settings carry a ring.')}</span>}
      {ui.selection > 0 && <span className="edit-count">{t('{n} selected', { n: ui.selection })}</span>}
      {EDIT_BAR_COMMANDS.map((id) => resolve(id, ui)).filter((command) => command.visible).map((command) => <CommandButton key={command.id} command={command} run={run} />)}
      {children}
    </div>
  </>;
}


/**
 * THE EDIT SUPPORTS BLOCK IN A DENTAL STEP'S PANEL, one column in the order a hand works it (owner's review,
 * 2026-12-02: "the button sizes and positions and groups arent optimal"; Stitch variant V1, Fable + Codex round 37,
 * `docs/design.md`): the tool, that tool's options under a hairline, one line saying what a click does, the selection's
 * actions only while something is selected, Generate on its own row (it rebuilds everything), and the keys last. The
 * overlay bar of the plain editor keeps its own row layout (`EditTools` without `engaged`).
 */
function PanelEditTools({ gesture, ui, clickReach, send, run, onPickTool, children }: {
  gesture: EditGesture | undefined;
  ui: UiState;
  clickReach: { value: number; onChange: (value: number, edit?: string) => void };
  send: (event: SessionEvent) => void;
  run: (id: CommandId) => void;
  onPickTool?: (tool: 'add' | 'select') => void;
  children?: React.ReactNode;
}) {
  const generate = resolve('edit.generate', ui);
  const selectionActions = (['edit.clearSelection', 'edit.deleteSelection'] as const).map((id) => resolve(id, ui)).filter((command) => command.visible);
  // MOVE IS A SELECTED TIP DRAGGED (`supports/tipMove.ts`: Select tool, Click style, the tip selected first). It worked
  // and nothing said so - the owner asked whether a support could be moved at all - so the line says it here.
  const line = gesture === undefined ? undefined
    : gesture.kind === 'add' ? kindText('click the aligner to add one; right-click or Ctrl+click removes.', ui.dentalKind)
      : gesture.kind === 'drag' ? 'drag over supports to select them, then press Delete.'
        : 'click a support to select it, then drag it to move it.';
  return <div className="edit-stack">
    <Segmented className="segmented edit-tool-switch" label={t('Edit tool')} value={gesture === undefined ? undefined : gesture.kind === 'add' ? 'add' : 'select'}
      onChange={(tool) => (onPickTool ? onPickTool(tool) : send({ type: 'setTool', tool }))} options={[
        { value: 'add', label: t('Add supports'), hint: 'Click the model to add a support; right-click or Ctrl+click a support to remove it' },
        { value: 'select', label: t('Select supports'), hint: 'Pick supports to move or delete them' },
      ]} />
    {gesture !== undefined && <div className="edit-options">
      {gesture.kind === 'add'
        ? <>
          <Segmented className="segmented" label={t('What a click does')} value={ui.addAction} onChange={(action) => run(action === 'add' ? 'edit.add' : 'edit.remove')} options={(['edit.add', 'edit.remove'] as const).map((id) => {
            const { label, hint: text } = resolve(id, ui);
            return { value: id === 'edit.add' ? 'add' as const : 'remove' as const, label: t(label), hint: text };
          })} />
          <ClickReachField ui={ui} {...clickReach} />
        </>
        : <SelectStyleSwitch gesture={gesture} ui={ui} send={send} run={run} compact />}
      {line && <p className="tool-engaged" role="status"><strong>{gesture.kind === 'add' ? t('Adding supports:') : t('Selecting supports:')}</strong> {t(line)}</p>}
    </div>}
    {ui.selection > 0 && selectionActions.length > 0 && <div className="edit-selection">
      <span className="edit-count">{t('{n} selected', { n: ui.selection })}</span>
      {selectionActions.map((command) => <CommandButton key={command.id} command={command} run={run} />)}
    </div>}
    {generate.visible && <div className="edit-generate"><CommandButton command={generate} run={run} /></div>}
    <div className="edit-keys">
      <span className="edit-hint"><kbd>{t('Right-click')}</kbd>{gesture?.kind === 'add' && <> / <kbd>Ctrl</kbd>+<kbd>{t('Click')}</kbd></>} {t('remove')}</span>
      <span className="edit-hint"><KeyCaps shortcut={resolve('history.undo', ui).shortcut!} /> {t('undo')}</span>
      {ui.customisedActive > 0 && <span className="edit-hint">{t('Supports with their own settings carry a ring.')}</span>}
    </div>
    {children}
  </div>;
}

/** How to select: Click picks one at a time; Drag over paints a selection with the circle (its Select | Unselect switch, Shift hint and size under it). */
export function SelectStyleSwitch({ gesture, ui, send, run, compact = false }: {
  gesture: Exclude<EditGesture, { kind: 'add' }>;
  ui: UiState;
  send: (event: SessionEvent) => void;
  run: (id: CommandId) => void;
  /** A dental panel's compact form: a plain segmented switch, Drag over's own settings under it rather than inside it. */
  compact?: boolean;
}) {
  if (compact) {
    return <>
      <Segmented className="segmented" label={t('How to select')} value={gesture.kind === 'drag' ? 'brush' : 'click'} onChange={(style) => send({ type: 'setSelectStyle', style })} options={[
        { value: 'click', icon: <Icon name="tool-pointer" />, label: t('Click'), hint: 'Click supports one at a time to select them' },
        { value: 'brush', icon: <Icon name="tool-brush" />, label: t('Drag over'), hint: 'Drag over the model or its supports to select many at once. A drag that starts on empty space turns the view' },
      ]} />
      {gesture.kind === 'drag' && <div className="drag-under">
        <DragActionSwitch ui={ui} run={run} />
        <span className="drag-shift-hint">{t(gesture.flipped ? (gesture.base === 'select' ? 'Release Shift to select' : 'Release Shift to unselect') : gesture.base === 'select' ? 'Hold Shift to unselect' : 'Hold Shift to select')}</span>
        <RangeField
          layout="stack" label="Circle size" ui="select-circle-size" unit="{n} px" hint="Radius of the circle around the pointer, in screen pixels: supports it passes over are selected"
          min={8} max={80} step={4} value={gesture.brush.radius}
          onChange={(radius) => send({ type: 'setBrushRadius', radius })}
          onAdjust={(sizing) => send({ type: 'setBrushSizing', sizing })}
        />
      </div>}
    </>;
  }
  return <Segmented className="tool-choice" label={t('How to select')} value={gesture.kind === 'drag' ? 'brush' : 'click'} onChange={(style) => send({ type: 'setSelectStyle', style })} options={[
        { value: 'click', icon: <Icon name="tool-pointer" />, label: t('Click'), hint: 'Click supports one at a time to select them' },
        {
          value: 'brush', icon: <Icon name="tool-brush" />, label: t('Drag over'), hint: 'Drag over the model or its supports to select many at once. A drag that starts on empty space turns the view',
          // The tool's own size, under it: shown only while Drag over is the way to select.
          under: gesture.kind === 'drag' && <div className="drag-under">
            <DragActionSwitch ui={ui} run={run} />
            <span className="drag-shift-hint">{t(gesture.flipped ? (gesture.base === 'select' ? 'Release Shift to select' : 'Release Shift to unselect') : gesture.base === 'select' ? 'Hold Shift to unselect' : 'Hold Shift to select')}</span>
            <RangeField
              layout="stack" label="Circle size" ui="select-circle-size" unit="{n} px" hint="Radius of the circle around the pointer, in screen pixels: supports it passes over are selected"
              min={8} max={80} step={4} value={gesture.brush.radius}
              onChange={(radius) => send({ type: 'setBrushRadius', radius })}
              onAdjust={(sizing) => send({ type: 'setBrushSizing', sizing })}
            />
          </div>,
        },
      ]} />;
}

/**
 * Select | Unselect (registry edit.dragSelect, edit.dragUnselect): the pressed one is what a drag
 * does now, so holding Shift moves the press to the other one and releasing it moves it back.
 */
export function DragActionSwitch({ ui, run }: { ui: UiState; run: (id: CommandId) => void }) {
  return <div className="segmented" role="group" aria-label={t('Dragging over supports')}>
    {(['edit.dragSelect', 'edit.dragUnselect'] as const).map((id) => <CommandButton key={id} command={resolve(id, ui)} run={run} />)}
  </div>;
}

/** Click reach from the registry as a number field: the same control as the Advanced row of the right panel. */
export function ClickReachField({ ui, value, onChange }: { ui: UiState; value: number; onChange: (value: number, edit?: string) => void }) {
  const { label, hint } = resolve('setting.clickReach', ui);
  return <NumberField label={t(label)} ui="click-reach" unit="mm" step={0.1} limits={settingLimits.eraseRadius} value={value} hint={t(hint)} onChange={onChange} />;
}
