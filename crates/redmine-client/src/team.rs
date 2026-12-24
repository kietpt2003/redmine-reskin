use super::calendar::EntriesPage;
use super::tasks::append_filters;
use super::*;
use redmine_core::*;
use serde::Deserialize;

/// Requests to Redmine for one part of a month; the app asks for the next part itself.
const PAGES: usize = 10;

#[derive(Deserialize)]
struct IssuesPage {
    issues: Vec<Issue>,
}

impl RedmineSession {
    /// The time log filters are the same in Redmine's report and in its list.
    pub async fn team_options(&self) -> Result<TaskOptions, ApiError> {
        self.filter_page("time_entries/report").await
    }

    pub async fn team_entries(&self, query: &TeamQuery) -> Result<TeamEntries, ApiError> {
        validate_team(query)?;
        let (from, to) = month_range(&query.month)?;
        let month = ReportCondition {
            key: "spent_on".into(),
            operator: "><".into(),
            values: vec![from.clone(), to.clone()],
        };
        let mut entries: Vec<TimeEntry> = Vec::new();
        let mut offset = query.offset;
        let mut total = 0;
        for _ in 0..PAGES {
            let mut target = self.endpoint("time_entries.json");
            {
                let mut pairs = target.query_pairs_mut();
                pairs
                    .append_pair("set_filter", "1")
                    .append_pair("sort", "spent_on:asc,id:asc");
                append_filters(&mut pairs, query.filters.iter().chain([&month]));
                pairs
                    .append_pair("limit", "100")
                    .append_pair("offset", &offset.to_string());
            }
            let page: EntriesPage = self.json(target).await?;
            let count = page.time_entries.len();
            if page.offset != offset
                || (count == 0 && offset < page.total_count)
                || page.time_entries.iter().any(|entry| {
                    !entry.hours.is_finite()
                        || entry.hours < 0.0
                        || entry.spent_on < from
                        || entry.spent_on > to
                })
            {
                return Err(ApiError::new(ErrorCode::UnexpectedResponse));
            }
            entries.extend(page.time_entries);
            offset += count;
            total = page.total_count;
            if offset >= total {
                break;
            }
        }
        Ok(TeamEntries {
            entries,
            total,
            next: (offset < total).then_some(offset),
        })
    }

    /// Reads many issues at once; those the account cannot see are left out.
    pub async fn issues(&self, lookup: &IssueLookup) -> Result<Vec<Issue>, ApiError> {
        validate_lookup(lookup)?;
        let ids: Vec<String> = lookup.ids.iter().map(u32::to_string).collect();
        let mut target = self.endpoint("issues.json");
        target.query_pairs_mut().extend_pairs([
            ("issue_id", ids.join(",").as_str()),
            ("status_id", "*"),
            ("limit", "100"),
        ]);
        let page: IssuesPage = self.json(target).await?;
        if page
            .issues
            .iter()
            .any(|issue| !lookup.ids.contains(&issue.id))
        {
            return Err(ApiError::new(ErrorCode::UnexpectedResponse));
        }
        Ok(page.issues)
    }
}

#[cfg(test)]
mod tests;
