use super::calendar::validation_error;
use super::*;
use redmine_core::*;
use scraper::ElementRef;
use serde_json::{Map, Value};

impl RedmineSession {
    /// Reads the choices from Redmine's own report page, so they follow the account's permissions.
    pub async fn report_options(&self) -> Result<ReportOptions, ApiError> {
        let response = self.get(self.endpoint("time_entries/report")).await?;
        parse_options(&self.authenticated_body(response).await?)
    }

    pub async fn report_filter_options(&self, key: &str) -> Result<Vec<FieldOption>, ApiError> {
        if !valid_report_key(key) {
            return Err(ApiError::new(ErrorCode::InvalidInput));
        }
        let mut target = self.endpoint("queries/filter");
        target
            .query_pairs_mut()
            .append_pair("type", "TimeEntryQuery")
            .append_pair("name", key);
        let response = self.get(target).await?;
        let body = self.authenticated_body(response).await?;
        serde_json::from_str(&body)
            .map(|values| choices(&values))
            .map_err(|_| ApiError::new(ErrorCode::UnexpectedResponse))
    }

    pub async fn time_report(&self, query: &ReportQuery) -> Result<TimeReport, ApiError> {
        validate_report(query)?;
        let mut target = self.endpoint("time_entries/report");
        {
            let mut pairs = target.query_pairs_mut();
            pairs
                .append_pair("set_filter", "1")
                .append_pair("columns", &query.columns)
                .append_pair("criteria[]", &query.criterion);
            for filter in &query.filters {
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
        let response = self.get(target).await?;
        parse_report(&self.authenticated_body(response).await?)
    }
}

fn text(node: ElementRef) -> String {
    let text = node.text().collect::<String>();
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn unexpected() -> ApiError {
    ApiError::new(ErrorCode::UnexpectedResponse)
}

/// Redmine sends choices as "name" or ["name", "value", group].
fn choices(values: &Value) -> Vec<FieldOption> {
    let option = |item: &Value| {
        let (label, value) = match item {
            Value::Array(pair) => (pair.first()?, pair.get(1)?),
            single => (single, single),
        };
        let plain = |value: &Value| match value {
            Value::String(text) => Some(text.clone()),
            Value::Number(number) => Some(number.to_string()),
            _ => None,
        };
        Some(FieldOption {
            label: plain(label)?,
            value: plain(value).filter(|value| !value.is_empty())?,
        })
    };
    values
        .as_array()
        .map(|items| items.iter().filter_map(option).collect())
        .unwrap_or_default()
}

fn parse_options(html: &str) -> Result<ReportOptions, ApiError> {
    let doc = Html::parse_document(html);
    let select = |css: &str| -> Vec<FieldOption> {
        doc.select(&selector(css))
            .filter_map(|node| {
                let value = node
                    .value()
                    .attr("value")
                    .filter(|value| !value.is_empty())?;
                Some(FieldOption {
                    value: value.into(),
                    label: text(node),
                })
            })
            .collect()
    };
    // The filters are only in the page's script: var availableFilters = {...};
    let available = doc
        .select(&selector("script"))
        .find_map(|script| {
            let code = script.text().collect::<String>();
            let (_, rest) = code.split_once("var availableFilters")?;
            let (_, json) = rest.split_once('=')?;
            serde_json::Deserializer::from_str(json)
                .into_iter::<Map<String, Value>>()
                .next()?
                .ok()
        })
        .ok_or_else(unexpected)?;
    let filters = available
        .iter()
        .filter(|(key, _)| valid_report_key(key))
        .filter_map(|(key, config)| {
            Some(ReportFilter {
                key: key.clone(),
                label: config.get("name")?.as_str()?.into(),
                kind: config.get("type")?.as_str()?.into(),
                remote: config.get("remote").and_then(Value::as_bool) == Some(true),
                options: config.get("values").map(choices).unwrap_or_default(),
            })
        })
        .collect();
    let options = ReportOptions {
        columns: select("#columns option"),
        criteria: select("#criterias option"),
        filters,
    };
    if options.columns.is_empty() || options.criteria.is_empty() {
        return Err(unexpected());
    }
    Ok(options)
}

fn parse_report(html: &str) -> Result<TimeReport, ApiError> {
    let doc = Html::parse_document(html);
    if doc.select(&selector("#errorExplanation")).next().is_some() {
        return Err(validation_error(html));
    }
    let Some(table) = doc.select(&selector("#time-report")).next() else {
        // Without matching time logs, Redmine shows the options but no table.
        return if doc.select(&selector("#columns")).next().is_some() {
            Ok(TimeReport::default())
        } else {
            Err(unexpected())
        };
    };
    let hours =
        |row: ElementRef| -> Vec<String> { row.select(&selector("td.hours")).map(text).collect() };
    let mut report = TimeReport {
        headers: table.select(&selector("thead th")).map(text).collect(),
        ..Default::default()
    };
    for row in table.select(&selector("tbody tr")) {
        if row.value().classes().any(|class| class == "total") {
            report.totals = hours(row);
        } else {
            report.rows.push(ReportRow {
                name: row
                    .select(&selector("td.name"))
                    .next()
                    .map(text)
                    .unwrap_or_default(),
                hours: hours(row),
            });
        }
    }
    // Hours must never appear under the wrong period.
    let width = report.headers.len();
    if report
        .rows
        .iter()
        .map(|row| &row.hours)
        .chain([&report.totals])
        .any(|hours| hours.len() + 1 != width)
    {
        return Err(unexpected());
    }
    Ok(report)
}

#[cfg(test)]
mod tests;
