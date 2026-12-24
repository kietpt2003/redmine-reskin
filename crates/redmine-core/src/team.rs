use crate::{ApiError, ErrorCode, ReportCondition, TimeEntry, business_error, valid_conditions};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// Issues read by one lookup: the most Redmine sends at once.
pub const MAX_LOOKUP: usize = 100;

/// A month of time logs of anyone the account may see, narrowed by Redmine's own filters.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(deny_unknown_fields)]
pub struct TeamQuery {
    pub month: String,
    pub filters: Vec<ReportCondition>,
    /// The previous part's `next`; 0 for the first one.
    pub offset: usize,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct TeamEntries {
    pub entries: Vec<TimeEntry>,
    pub total: usize,
    // Where the month continues, null at its end.
    pub next: Option<usize>,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(deny_unknown_fields)]
pub struct IssueLookup {
    pub ids: Vec<u32>,
}

pub fn validate_team(query: &TeamQuery) -> Result<(), ApiError> {
    // The month already filters the dates, and Redmine takes each filter once.
    if query.offset > 100_000 || query.filters.iter().any(|filter| filter.key == "spent_on") {
        return Err(business_error(
            ErrorCode::InvalidInput,
            "Bộ lọc lịch không hợp lệ.",
        ));
    }
    valid_conditions(&query.filters)
}

pub fn validate_lookup(lookup: &IssueLookup) -> Result<(), ApiError> {
    if lookup.ids.is_empty() || lookup.ids.len() > MAX_LOOKUP || lookup.ids.contains(&0) {
        return Err(business_error(
            ErrorCode::InvalidInput,
            "Mã issue không hợp lệ.",
        ));
    }
    Ok(())
}
