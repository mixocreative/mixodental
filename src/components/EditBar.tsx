import { resolve, type CommandId, type UiState } from '@mixo-geocore/editing/commands';
import type { EditGesture } from '@mixo-geocore/editing/gesture';
import type { SessionEvent } from '@mixo-geocore/editing/session';
import { settingLimits } from '@mixo-geocore/host/core/supports/settings';
import { t } from '../i18n';
import { kindText, type WordKind } from '../denture/kindText';
import { CommandButton } from './CommandButton';
import { KeyCaps } from './KeyCaps';
import { NumberField } from './NumberField';
import { RangeField } from './RangeField';
import { Segmented } from './Segmented';
import { Icon } from '../ui/Icon';

export type { EditGesture };

/*
 * ONE EDITOR, FOUR TOOLS (round 42, Fable + Codex, 2026-12-03; `docs/design.md`). Add | Remove | Select | Drag over, one
 * switch, the same in the dental step's panel and in the plain editor's bar over the viewport. They used to be two
 * levels - Add supports (then "What a click does": Add | Remove) and Select supports (then "How to select": Click |
 * Drag over) - and a second way to remove sat on the right button and on Ctrl+click in every tool, with a held Shift
 * flipping what a Drag over stroke did. Now the tool in hand is the whole answer to "what will this click do": no
 * modifier changes it (`editing/pick.ts`), and every option is a visible control.
 *
 * The four map onto the session's existing fields, so nothing saved or undone changes shape: Add and Remove are the
 * `add` tool with its `addAction`, Select and Drag over the `select` tool with its `selectStyle`.
 */

/** The tool in hand, as the switch names it. */
export type EditToolChoice = 'add' | 'remove' | 'select' | 'drag';

/** The switch's value for a gesture; undefined: no tool in hand yet. */
export function toolChoiceOf(gesture: EditGesture | undefined): EditToolChoice | undefined {
  if (gesture === undefined) return undefined;
  if (gesture.kind === 'add') return gesture.remove ? 'remove' : 'add';
  return gesture.kind === 'drag' ? 'drag' : 'select';
}

/** What a click does with each tool, in the panel's one line (completed by the strong label before it). */
export function toolLine(choice: EditToolChoice, kind: WordKind | undefined, unselect = false): string {
  switch (choice) {
    case 'add': return kindText('click the aligner to add a support.', kind);
    case 'remove': return 'click a support to remove it.';
    case 'select': return 'click a support to select it, or drag its tip to move it.';
    // Drag over in Unselect takes supports OUT of the selection, as the badge already says (UX sweep B7).
    case 'drag': return unselect ? 'drag over supports to unselect them.' : 'drag over supports to select them, then press Delete.';
  }
}

const TOOL_LABEL: Record<EditToolChoice, string> = {
  add: 'Adding supports:', remove: 'Removing supports:', select: 'Selecting supports:', drag: 'Selecting supports:',
};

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
  pick: 'Click a support to select it, or drag its tip to move it',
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

/** The four tools as one switch. `onPickTool`: how a dental step picks (and arms) the session tool; default sets it. */
function ToolSwitch({ gesture, send, run, onPickTool, className }: {
  gesture: EditGesture | undefined;
  send: (event: SessionEvent) => void;
  run: (id: CommandId) => void;
  onPickTool: ((tool: 'add' | 'select') => void) | undefined;
  className: string;
}) {
  const pick = (choice: EditToolChoice) => {
    const tool = choice === 'add' || choice === 'remove' ? 'add' : 'select';
    if (onPickTool) onPickTool(tool); else send({ type: 'setTool', tool });
    if (tool === 'add') run(choice === 'add' ? 'edit.add' : 'edit.remove');
    else send({ type: 'setSelectStyle', style: choice === 'drag' ? 'brush' : 'click' });
  };
  return <Segmented className={className} label={t('Edit tool')} value={toolChoiceOf(gesture)} onChange={pick} options={[
    { value: 'add', ui: 'edit-tool-add', label: t('Add'), hint: 'Click the model to add supports' },
    { value: 'remove', ui: 'edit-tool-remove', label: t('Remove'), hint: 'Click a support to remove it' },
    { value: 'select', ui: 'edit-tool-select', icon: <Icon name="tool-pointer" />, label: t('Select'), hint: 'Click a support to select it, or drag its tip to move it' },
    { value: 'drag', ui: 'edit-tool-drag', icon: <Icon name="tool-brush" />, label: t('Drag over'), hint: 'Drag over the model or its supports to select many at once. A drag that starts on empty space turns the view' },
  ]} />;
}

/** The options of the tool in hand: Click reach for Remove, Select | Unselect and the circle for Drag over. */
function ToolOptions({ gesture, ui, clickReach, send, run }: {
  gesture: EditGesture | undefined;
  ui: UiState;
  clickReach: { value: number; onChange: (value: number, edit?: string) => void };
  send: (event: SessionEvent) => void;
  run: (id: CommandId) => void;
}) {
  if (gesture?.kind === 'add' && gesture.remove) return <ClickReachField ui={ui} {...clickReach} />;
  if (gesture?.kind === 'drag') return <DragOptions gesture={gesture} ui={ui} send={send} run={run} />;
  return null;
}

/**
 * The tools of Support Edit Mode without its frame, badge or Done: the tool switch, its options, the selection's
 * actions. Dental steps reuse them (`engaged`: the one-column panel block); `children` end the last row.
 */
export function EditTools({ gesture, ui, clickReach, send, run, children, engaged, onPickTool }: {
  /** The tool in hand, or undefined where there is none yet. */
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
      <ToolSwitch gesture={gesture} send={send} run={run} onPickTool={onPickTool} className="segmented" />
      <ToolOptions gesture={gesture} ui={ui} clickReach={clickReach} send={send} run={run} />
    </div>
    <div className="edit-row">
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
 * 2026-12-02; Stitch variant V1, Fable + Codex round 37, `docs/design.md`): the tool, that tool's options under a
 * hairline, one line saying what a click does, the selection's actions only while something is selected, Generate on
 * its own row (it rebuilds everything), and the undo key last. The plain editor's overlay bar shows the same switch and
 * options in its own row layout (`EditTools` without `engaged`).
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
  const choice = toolChoiceOf(gesture);
  return <div className="edit-stack">
    <ToolSwitch gesture={gesture} send={send} run={run} onPickTool={onPickTool} className="segmented edit-tool-switch" />
    {choice !== undefined && <div className="edit-options">
      <ToolOptions gesture={gesture} ui={ui} clickReach={clickReach} send={send} run={run} />
      <p className="tool-engaged" role="status"><strong>{t(TOOL_LABEL[choice])}</strong> {t(toolLine(choice, ui.dentalKind, gesture?.kind === 'drag' && gesture.brush.mode === 'unselect'))}</p>
    </div>}
    {ui.selection > 0 && selectionActions.length > 0 && <div className="edit-selection">
      <span className="edit-count">{t('{n} selected', { n: ui.selection })}</span>
      {selectionActions.map((command) => <CommandButton key={command.id} command={command} run={run} />)}
    </div>}
    {generate.visible && <div className="edit-generate"><CommandButton command={generate} run={run} /></div>}
    <div className="edit-keys">
      <span className="edit-hint"><KeyCaps shortcut={resolve('history.undo', ui).shortcut!} /> {t('undo')}</span>
      {ui.customisedActive > 0 && <span className="edit-hint">{t('Supports with their own settings carry a ring.')}</span>}
    </div>
    {children}
  </div>;
}

/** Drag over's own options: Select | Unselect (what a stroke does) and the circle's size. No held key changes either. */
function DragOptions({ gesture, ui, send, run }: {
  gesture: Extract<EditGesture, { kind: 'drag' }>;
  ui: UiState;
  send: (event: SessionEvent) => void;
  run: (id: CommandId) => void;
}) {
  return <div className="drag-under">
    <DragActionSwitch ui={ui} run={run} />
    <RangeField
      layout="stack" label="Circle size" ui="select-circle-size" unit="{n} px" hint="Radius of the circle around the pointer, in screen pixels: supports it passes over are selected"
      min={8} max={80} step={4} value={gesture.brush.radius}
      onChange={(radius) => send({ type: 'setBrushRadius', radius })}
      onAdjust={(sizing) => send({ type: 'setBrushSizing', sizing })}
    />
  </div>;
}

/** How to select, for the dental area step (Step 2): Click picks one at a time; Drag over paints a selection with the circle. */
export function SelectStyleSwitch({ gesture, ui, send, run }: {
  gesture: Exclude<EditGesture, { kind: 'add' }>;
  ui: UiState;
  send: (event: SessionEvent) => void;
  run: (id: CommandId) => void;
}) {
  return <Segmented className="tool-choice" label={t('How to select')} value={gesture.kind === 'drag' ? 'brush' : 'click'} onChange={(style) => send({ type: 'setSelectStyle', style })} options={[
    { value: 'click', icon: <Icon name="tool-pointer" />, label: t('Click'), hint: 'Click supports one at a time to select them' },
    {
      value: 'brush', icon: <Icon name="tool-brush" />, label: t('Drag over'), hint: 'Drag over the model or its supports to select many at once. A drag that starts on empty space turns the view',
      // The tool's own size, under it: shown only while Drag over is the way to select.
      under: gesture.kind === 'drag' && <DragOptions gesture={gesture} ui={ui} send={send} run={run} />,
    },
  ]} />;
}

/** Select | Unselect (registry edit.dragSelect, edit.dragUnselect): the pressed one is what a drag does. */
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
