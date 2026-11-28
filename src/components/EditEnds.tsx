// Copyright (c) Mixo Creative.

import { resolve, type CommandId, type UiState } from '@mixo-geocore/editing/commands';
import { CommandButton } from './CommandButton';

/**
 * ONE JOB: the two ways out of Edit - Discard changes, then Done, the screen's one primary
 * (docs/EDIT-WORKFLOW-PLAN.md section 7).
 *
 * Edit is a built file opened from the deck: it has no step to go back to and no step to go on to, so the supports
 * panels of both kinds draw THIS in place of Restore / Add another / Back / the way on. One component, so the aligner
 * and the denture cannot drift apart on the one question the owner raised: did my edits stay or go?
 */
export function EditEnds({ ui, run }: { ui: UiState; run: (id: CommandId) => void }) {
  return <div className="edit-row step-nav" data-ui="edit-ends">
    <CommandButton command={resolve('dental.editDiscard', ui)} run={run} className="danger" uiName="edit-discard" />
    <CommandButton command={resolve('dental.editDone', ui)} run={run} uiName="edit-done" />
  </div>;
}
