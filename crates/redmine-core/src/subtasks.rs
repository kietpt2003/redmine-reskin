use crate::{ExplorerTask, FieldChange, Issue, IssueField};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// Redmine's own "new issue" form for one parent and tracker.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SubtaskForm {
    pub parent: Issue,
    /// False when this tracker or the user's role cannot set a parent issue.
    pub parent_allowed: bool,
    pub tracker_id: u32,
    pub trackers: Vec<crate::FieldOption>,
    pub fields: Vec<IssueField>,
}

/// `changes` holds only the fields that differ from the form's defaults.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SubtaskInput {
    pub tracker_id: u32,
    pub changes: Vec<FieldChange>,
}

/// `task` is null when the issue was created but could not be read back.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct SubtaskSave {
    pub id: u32,
    pub task: Option<ExplorerTask>,
}
