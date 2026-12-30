use super::reports::{choices, filter_choices, script_value};
use super::*;
use redmine_core::*;
use scraper::ElementRef;
use serde::Deserialize;
use serde_json::{Map, Value};
use std::collections::{HashMap, HashSet};

#[derive(Deserialize)]
pub(super) struct Page {
    pub(super) issues: Vec<Task>,
    pub(super) total_count: usize,
    offset: usize,
}

impl RedmineSession {
    /// Reads the filters from Redmine's own issue list, so they follow the account's permissions.
    pub async fn task_options(&self) -> Result<TaskOptions, ApiError> {
        self.filter_page("issues").await
    }

    /// The filters a Redmine page offers, with its groups and operators.
    pub(super) async fn filter_page(&self, path: &str) -> Result<TaskOptions, ApiError> {
        let response = self.get(self.endpoint(path)).await?;
        parse_options(&self.authenticated_body(response).await?)
    }

    pub async fn task_filter_options(&self, key: &str) -> Result<Vec<FieldOption>, ApiError> {
        filter_choices(self, "IssueQuery", key).await
    }

    pub async fn tasks(&self, query: &TaskQuery) -> Result<TaskPage, ApiError> {
        validate_tasks(query)?;
        // Redmine only joins filters with "and", so each relation is its own list, read in the same
        // order and merged. One request at a time: this Redmine slows down under parallel scans.
        let lists: Vec<&[String]> = if query.related.len() < 2 {
            vec![&query.related]
        } else {
            query.related.chunks(1).collect()
        };
        let by_creation = query.sort.starts_with("created_on");
        let descending = query.sort.ends_with(":desc");
        // Redmine's timestamps are all in the same UTC format, so they sort as text.
        let date = |task: &Task| {
            if by_creation {
                task.created_on.clone()
            } else {
                task.updated_on.clone()
            }
        };
        let order = |a: &String, b: &String| if descending { b.cmp(a) } else { a.cmp(b) };
        let mut pages = Vec::new();
        let mut sum = 0;
        // Tasks after this date may still have unread ones from another list before them.
        let mut until: Option<String> = None;
        for (index, relations) in lists.iter().enumerate() {
            let offset = match query.offsets.get(index) {
                Some(None) => {
                    pages.push(None);
                    continue;
                }
                Some(Some(offset)) => *offset,
                None => 0,
            };
            let page = self.task_page(query, relations, offset, TASK_PAGE).await?;
            sum += page.total_count;
            if offset + page.issues.len() < page.total_count
                && let Some(last) = page.issues.last().map(date)
                && until.as_ref().is_none_or(|now| order(&last, now).is_lt())
            {
                until = Some(last);
            }
            pages.push(Some(page));
        }
        let mut found: HashMap<u32, Task> = HashMap::new();
        let mut next = Vec::new();
        for page in pages {
            let Some(page) = page else {
                next.push(None);
                continue;
            };
            let mut offset = page.offset;
            for task in page.issues {
                if until
                    .as_ref()
                    .is_some_and(|until| order(&date(&task), until).is_gt())
                {
                    break;
                }
                offset += 1;
                found.insert(task.id, task);
            }
            next.push((offset < page.total_count).then_some(offset));
        }
        let total = if !query.offsets.is_empty() {
            None
        } else if next.iter().all(Option::is_none) {
            Some(found.len())
        } else {
            Some(self.count_related(query, sum).await?)
        };
        let mut tasks: Vec<Task> = found.into_values().collect();
        tasks.sort_unstable_by(|a, b| {
            let by_id = if descending {
                b.id.cmp(&a.id)
            } else {
                a.id.cmp(&b.id)
            };
            order(&date(a), &date(b)).then(by_id)
        });
        Ok(TaskPage { tasks, total, next })
    }

    /// Tasks matching any relation, from the sum of each one: subtracts those counted twice.
    async fn count_related(&self, query: &TaskQuery, sum: usize) -> Result<usize, ApiError> {
        let related = &query.related;
        let mut shared = 0;
        for (index, first) in related.iter().enumerate() {
            for second in &related[index + 1..] {
                let pair = [first.clone(), second.clone()];
                shared += self.task_page(query, &pair, 0, 1).await?.total_count;
            }
        }
        let all = if related.len() == 3 {
            self.task_page(query, related, 0, 1).await?.total_count
        } else {
            0
        };
        Ok((sum + all).saturating_sub(shared))
    }

    pub(super) async fn task_page(
        &self,
        query: &TaskQuery,
        relations: &[String],
        offset: usize,
        limit: usize,
    ) -> Result<Page, ApiError> {
        let mut target = self.endpoint("issues.json");
        {
            let direction = query.sort.rsplit(':').next().unwrap_or("desc");
            let mut pairs = target.query_pairs_mut();
            pairs
                .append_pair("set_filter", "1")
                .append_pair("sort", &format!("{},id:{direction}", query.sort));
            let mine: Vec<ReportCondition> = relations
                .iter()
                .map(|key| ReportCondition {
                    key: key.clone(),
                    operator: "=".into(),
                    values: vec!["me".into()],
                })
                .collect();
            append_filters(&mut pairs, query.filters.iter().chain(&mine));
            pairs
                .append_pair("limit", &limit.to_string())
                .append_pair("offset", &offset.to_string());
        }
        let page: Page = self.json(target).await?;
        if page.offset != offset || (page.issues.is_empty() && offset < page.total_count) {
            return Err(ApiError::new(ErrorCode::UnexpectedResponse));
        }
        Ok(page)
    }
}

/// The filters as Redmine's own forms send them.
pub(super) fn append_filters<'a>(
    pairs: &mut url::form_urlencoded::Serializer<'_, url::UrlQuery<'_>>,
    filters: impl IntoIterator<Item = &'a ReportCondition>,
) {
    for filter in filters {
        pairs
            .append_pair("f[]", &filter.key)
            .append_pair(&format!("op[{}]", filter.key), &filter.operator);
        for value in &filter.values {
            pairs.append_pair(&format!("v[{}][]", filter.key), value.trim());
        }
    }
    // Keeps Redmine from adding its default filters when none is chosen.
    pairs.append_pair("f[]", "");
}

fn parse_options(html: &str) -> Result<TaskOptions, ApiError> {
    let doc = Html::parse_document(html);
    let object = |name: &str| match script_value(&doc, name) {
        Some(Value::Object(map)) => Some(map),
        _ => None,
    };
    let available = object("availableFilters")
        .filter(|filters| !filters.is_empty())
        .ok_or_else(|| ApiError::new(ErrorCode::UnexpectedResponse))?;
    // Redmine groups and orders the filters only in its "Add filter" list.
    let mut places: HashMap<&str, (usize, &str)> = HashMap::new();
    for (index, option) in doc
        .select(&selector("#add_filter_select option"))
        .enumerate()
    {
        let group = option
            .parent()
            .and_then(ElementRef::wrap)
            .and_then(|parent| parent.value().attr("label"));
        if let Some(key) = option.value().attr("value") {
            places.insert(key, (index, group.unwrap_or_default()));
        }
    }
    let place = |key: &str| places.get(key).copied().unwrap_or((usize::MAX, ""));
    let mut filters: Vec<TaskFilter> = available
        .iter()
        .filter(|(key, _)| valid_report_key(key))
        .filter_map(|(key, config)| {
            Some(TaskFilter {
                key: key.clone(),
                label: config.get("name")?.as_str()?.into(),
                kind: config.get("type")?.as_str()?.into(),
                group: place(key).1.into(),
                remote: config.get("remote").and_then(Value::as_bool) == Some(true),
                options: config.get("values").map(choices).unwrap_or_default(),
            })
        })
        .collect();
    filters.sort_by_key(|filter| place(&filter.key).0);
    Ok(TaskOptions {
        filters,
        operators: operators(
            object("operatorByType").unwrap_or_default(),
            object("operatorLabels").unwrap_or_default(),
        ),
        projects: script_value(&doc, "allProjects")
            .map(|values| choices(&values))
            .unwrap_or_default(),
    })
}

/// The operators of each filter type, in Redmine's order and wording.
fn operators(by_kind: Map<String, Value>, labels: Map<String, Value>) -> Vec<TaskOperators> {
    by_kind
        .into_iter()
        .map(|(kind, operators)| {
            let mut seen = HashSet::new();
            TaskOperators {
                kind,
                operators: operators
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(Value::as_str)
                    .filter(|operator| known_operator(operator) && seen.insert(*operator))
                    .map(|operator| FieldOption {
                        value: operator.into(),
                        label: labels
                            .get(operator)
                            .and_then(Value::as_str)
                            .unwrap_or(operator)
                            .into(),
                    })
                    .collect(),
            }
        })
        .collect()
}

#[cfg(test)]
mod tests;
