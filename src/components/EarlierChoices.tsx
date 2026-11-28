// Copyright (c) Mixo Creative.

import { resolve, type CommandId, type UiState } from '@mixo-geocore/editing/commands';
import { CommandButton } from './CommandButton';
import { Panel } from './Panel';
import { t } from '../i18n';

/**
 * ONE JOB: Edit's earlier choices - the steps a built file was made through, offered back as named actions that say
 * what they cost before they run (docs/EDIT-WORKFLOW-PLAN.md section 7, part 4; agreed by Fable and Codex as a short
 * VISIBLE list, not a fold, below the tools and settings).
 *
 * Edit support area and Edit rim are detours that come back to Edit (an aligner or a retainer; a denture's are left
 * out of this build). Change print angle cannot come back: a new angle changes every support, so it asks, removes
 * them and starts Prepare at Step 1. A key whose command is not visible is not drawn.
 */
export function EarlierChoices({ ui, run }: { ui: UiState; run: (id: CommandId) => void }) {
  if (!ui.dentalEditing) return null;
  const keys = (['dental.edit.area', 'dental.rim.enter', 'dental.edit.angle'] as const)
    .map((id) => resolve(id, ui)).filter((command) => command.visible);
  if (keys.length === 0) return null;
  return <Panel title={t('Earlier choices')} ui="edit-earlier-choices">
    <div className="edit-row">
      {keys.map((command) => <CommandButton key={command.id} command={command} run={run} uiName={`earlier-${command.id.split('.').pop()}`} />)}
    </div>
  </Panel>;
}
