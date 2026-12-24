import http from 'node:http';

export async function redmineFixture() {
  const mode = {
    failLogin: false,
    crossRedirect: false,
    twoFactor: false,
    expired: false,
    forbidden: false,
    unsupported: false,
    conflict: false,
    rejectWrite: false,
    reloadFailure: false,
    keyVersion: 1,
    logStatus: 201,
    reportPage: '',
    emptyLog: false,
    brokenCreate: false,
    related: null,
    repeat: 1,
  };
  const calls = [];
  const writes = [];
  const logs = [];
  const created = [];
  const issues = new Map(
    [11, 12, 13].map((id) => [
      id,
      {
        id,
        subject: `Task ${id}`,
        project: { id: 1, name: 'Demo' },
        tracker: { id: 3, name: 'Task' },
        status: { id: 2, name: 'In Progress' },
        done_ratio: 20,
        description: 'Fixture',
        assigned_to: { id: 42, name: 'Demo' },
        priority: { id: 1, name: 'Normal' },
        start_date: '2026-12-01',
        due_date: '2026-12-31',
        lock: 4,
      },
    ]),
  );
  const key = (id = 42) => `fixtureAPIkey${id}version${mode.keyVersion}abcd`;
  const accounts = { demo: 42, second: 43 };
  const form = (issue) =>
    `<form id="issue-form"><input type="hidden" name="authenticity_token" value="csrf&amp;fixture"><input type="hidden" name="issue[lock_version]" value="${issue.lock}"><label for="subject">Subject *</label><input name="issue[subject]" id="subject" value="${issue.subject}" required><label for="status">Status</label><select name="issue[status_id]" id="status"><option value="2" ${issue.status.id === 2 ? 'selected' : ''}>In Progress</option><option value="77" ${issue.status.id === 77 ? 'selected' : ''}>${mode.unsupported ? 'Review' : 'Resolved'}</option><option value="99" disabled>Closed</option></select><label for="done">Progress</label><select name="issue[done_ratio]" id="done"><option value="20" ${issue.done_ratio === 20 ? 'selected' : ''}>20 %</option><option value="100" ${issue.done_ratio === 100 ? 'selected' : ''}>100 %</option></select><textarea name="issue[description]">Text &amp; description</textarea><input name="issue[priority_id]" disabled value="1"><input name="issue[assigned_to_id]" readonly value="42"><input name="issue[admin]" value="yes"><label for="custom">Custom</label><select id="custom" name="issue[custom_field_values][12][]" multiple><option value="A" selected>A</option><option value="B">B</option></select></form>`;
  const login =
    '<form><input name="authenticity_token" value="csrf&amp;fixture"><input name="password" type="password"></form>';
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const url = new URL(req.url, 'http://fixture');
    const cookie = req.headers.cookie ?? '';
    const loginName = /auth=([^;]+)/.exec(cookie)?.[1];
    const actor = accounts[loginName] ?? 42;
    calls.push({
      path: url.pathname,
      query: url.searchParams,
      method: req.method,
      headers: req.headers,
      body,
    });
    const send = (status, value, headers = {}) => {
      res.writeHead(status, {
        'Content-Type': typeof value === 'string' ? 'text/html' : 'application/json',
        ...headers,
      });
      res.end(typeof value === 'string' ? value : JSON.stringify(value));
    };
    if (url.pathname === '/login' && req.method === 'GET')
      return send(200, login, {
        'Set-Cookie': ['preflight=ready; Path=/', 'secondary=kept; Path=/'],
      });
    if (url.pathname === '/login' && req.method === 'POST') {
      const params = new URLSearchParams(body);
      if (
        params.get('authenticity_token') !== 'csrf&fixture' ||
        !cookie.includes('preflight=ready') ||
        !cookie.includes('secondary=kept')
      )
        return send(403, 'No CSRF/cookie');
      if (mode.crossRedirect) return send(302, '', { Location: 'https://foreign.invalid/collect' });
      if (mode.twoFactor) return send(302, '', { Location: '/account/twofa' });
      if (mode.failLogin || params.get('password') !== 'valid') return send(200, login);
      return send(302, '', {
        Location: '/my/page',
        'Set-Cookie': `auth=${params.get('username')}; Path=/; HttpOnly`,
      });
    }
    if (mode.expired || !loginName) return send(302, '', { Location: '/login' });
    if (url.pathname === '/my/account') {
      if (mode.forbidden) return send(403, 'Forbidden');
      return send(
        200,
        `<div id="loggedas"><a href="/users/${actor}">${loginName}</a></div><input name="user[firstname]" value="Demo"><input name="user[lastname]" value="User">`,
      );
    }
    if (url.pathname === '/my/api_key') return send(200, `<pre>${key(actor)}</pre>`);
    if (url.pathname.endsWith('.json') && req.headers['x-redmine-api-key'] !== key(actor))
      return send(401, { errors: ['API key required'] });
    if (mode.forbidden) return send(403, { errors: ['Forbidden'] });
    const id = Number(/^\/issues\/(\d+)/.exec(url.pathname)?.[1]);
    const issue = issues.get(id);
    if (/^\/issues\/\d+\.json$/.test(url.pathname)) {
      if (mode.reloadFailure && writes.length) return send(503, { errors: ['offline'] });
      return issue ? send(200, { issue }) : send(404, { errors: ['missing'] });
    }
    if (issue && url.pathname.endsWith('/edit'))
      return send(200, form(issue), { 'Set-Cookie': 'editor=yes; Path=/; HttpOnly' });
    if (issue && url.pathname === `/issues/${id}` && req.method === 'POST') {
      const params = new URLSearchParams(body);
      if (
        params.get('authenticity_token') !== 'csrf&fixture' ||
        params.get('_method') !== 'put' ||
        !cookie.includes('editor=yes')
      )
        return send(403, 'CSRF/editor cookie missing');
      if (mode.conflict || params.get('issue[lock_version]') !== String(issue.lock))
        return send(409, 'Conflict');
      if (mode.rejectWrite)
        return send(422, '<div id="errorExplanation"><li>Required custom field missing</li></div>');
      writes.push({ id, params });
      if (params.has('issue[subject]')) issue.subject = params.get('issue[subject]');
      if (params.has('issue[status_id]'))
        issue.status = { id: Number(params.get('issue[status_id]')), name: 'Resolved' };
      if (params.has('issue[done_ratio]'))
        issue.done_ratio = Number(params.get('issue[done_ratio]'));
      issue.lock++;
      return send(302, '', { Location: `/issues/${id}` });
    }
    if (issue && url.pathname.endsWith('/time_entries/new'))
      return send(
        200,
        '<form><select name="time_entry[activity_id]"><option value="">Please select</option><option value="5" selected>Development</option><option value="6">Review</option></select></form>',
      );
    if (url.pathname === '/queries/filter')
      return send(200, [
        ['<< me >>', 'me'],
        ['Demo', 42, 'active'],
      ]);
    if (url.pathname === '/time_entries/report') {
      if (!url.searchParams.has('set_filter'))
        return send(
          200,
          `<select id="columns"><option value="year">Year</option><option value="month" selected>Month</option></select><select id="criterias"><option value=""></option><option value="project">Project</option></select><script>var operatorByType = {"list":["=","!"]};
var availableFilters = {"spent_on":{"type":"date_past","name":"Date"},"user_id":{"type":"list","name":"User","remote":true},"activity_id":{"type":"list","name":"Activity","values":[["Dev }; \\"x\\"","9"],["Design","8"]]},"bad key":{"type":"list","name":"Bad"}};
var labelDayPlural = "days";</script>`,
        );
      if (mode.reportPage) return send(200, mode.reportPage);
      return send(
        200,
        '<select id="columns"></select><table id="time-report"><thead><tr><th>Project</th><th>2026-11</th><th>2026-12</th><th>Total time</th></tr></thead><tbody><tr class="last-level"><td class="name">Hub &amp; Agent</td><td class="hours"></td><td class="hours"><span>2</span><span>:30</span></td><td class="hours">2:30</td></tr><tr class="total"><td>Total time</td><td class="hours"></td><td class="hours">2:30</td><td class="hours">2:30</td></tr></tbody></table>',
      );
    }
    if (url.pathname === '/time_entries.json' && req.method === 'POST') {
      if (mode.logStatus !== 201) return send(mode.logStatus, { errors: ['Invalid activity'] });
      const input = JSON.parse(body).time_entry;
      const entry = {
        id: 100 + logs.length,
        user: { id: actor, name: loginName },
        project: { id: 1, name: 'Demo' },
        issue: { id: input.issue_id },
        hours: input.hours,
        spent_on: input.spent_on,
        comments: input.comments,
        activity: { id: input.activity_id, name: 'Development' },
      };
      logs.push(entry);
      return send(201, mode.emptyLog ? '' : { time_entry: entry });
    }
    if (url.pathname === '/time_entries.json') {
      const all = [
        [1, '2026-12-01', actor, 5],
        [2, '2026-12-01', actor, 3],
        [3, '2026-12-02', 99, 8],
        [4, '2026-11-30', actor, 8],
        [5, '2026-12-02', actor, 7.5],
      ].map(([id, spent_on, user, hours]) => ({
        id,
        spent_on,
        user: { id: user, name: 'User' },
        project: { id: 1, name: 'Demo' },
        issue: { id: 11 },
        hours,
        comments: null,
      }));
      const offset = Number(url.searchParams.get('offset') || 0);
      const people = url.searchParams.getAll('v[user_id][]');
      if (url.searchParams.has('set_filter')) {
        const [from, to] = url.searchParams.getAll('v[spent_on][]');
        const found = all.filter(
          (e) =>
            e.spent_on >= from &&
            e.spent_on <= to &&
            (!people.length || people.includes(e.user.id === actor ? 'me' : String(e.user.id))),
        );
        // A long month: every matching log repeated.
        const many = Array.from({ length: mode.repeat }, (_, i) =>
          found.map((e) => ({ ...e, id: e.id + i * 10 })),
        ).flat();
        return send(200, {
          time_entries: many.slice(offset, offset + 2),
          total_count: many.length,
          offset,
        });
      }
      return send(200, {
        time_entries: all.slice(offset, offset + 2),
        total_count: all.length,
        offset,
        limit: 2,
      });
    }
    if (url.pathname === '/projects/1/issues/new') {
      const sub = url.searchParams.get('issue[tracker_id]') === '5';
      // Only the Sub Task tracker accepts a parent; required marks are in the labels.
      return send(
        200,
        `<form id="issue-form"><input type="hidden" name="authenticity_token" value="csrf&amp;fixture"><select name="issue[tracker_id]"><option value="3" ${sub ? '' : 'selected'}>Task</option><option value="5" ${sub ? 'selected' : ''}>Sub Task</option></select><label for="s">Subject<span class="required"> *</span></label><input id="s" name="issue[subject]" value=""><select name="issue[priority_id]"><option value="1">Low</option><option value="2" selected>Normal</option></select><label for="c">Team<span class="required"> *</span></label><select id="c" name="issue[custom_field_values][12]"><option value=""></option><option value="MB">MB</option></select><input name="issue[admin]" value="yes">${sub ? '<input name="issue[parent_issue_id]" value="11">' : ''}</form>`,
        { 'Set-Cookie': 'editor=yes; Path=/; HttpOnly' },
      );
    }
    if (url.pathname === '/projects/1/issues' && req.method === 'POST') {
      const params = new URLSearchParams(body);
      if (params.get('authenticity_token') !== 'csrf&fixture' || !cookie.includes('editor=yes'))
        return send(403, 'CSRF/editor cookie missing');
      created.push(params);
      if (mode.rejectWrite)
        return send(200, '<div id="errorExplanation"><li>Due date is invalid</li></div>');
      if (mode.brokenCreate) return send(502, 'Bad gateway');
      const id = 100 + created.length;
      issues.set(id, {
        ...issues.get(11),
        id,
        subject: params.get('issue[subject]'),
        parent: { id: Number(params.get('issue[parent_issue_id]')) },
        spent_hours: 0,
      });
      return send(302, '', { Location: `/issues/${id}` });
    }
    if (url.pathname === '/projects.json') {
      const statuses = {
        1: [
          { id: 1, name: 'Parent', status: 1 },
          { id: 2, name: 'Child', status: 1, parent: { id: 1 } },
        ],
        5: [{ id: 3, name: 'Closed', status: 5, parent: { id: 1 } }],
        9: [{ id: 4, name: 'Archived', status: 9 }],
      };
      const all = statuses[url.searchParams.get('status') ?? '1'] ?? [];
      const offset = Number(url.searchParams.get('offset') || 0);
      return send(200, {
        projects: all.slice(offset, offset + 2),
        total_count: all.length,
        offset,
      });
    }
    if (url.pathname === '/issues')
      return send(
        200,
        `<select id="add_filter_select"><option value=""></option><option value="status_id">Status</option><option value="author_id">Author</option><optgroup label="Date"><option value="due_date">Due date</option></optgroup></select><script>
var operatorLabels = {"=":"is","!":"is not","o":"open","t":"today","zz":"future"};
var operatorByType = {"list_status":["o","=","!","zz","="],"date":["t"]};
var availableFilters = {"due_date":{"type":"date","name":"Due date"},"cf_7":{"type":"list","name":"Unlisted","values":["MB"]},"author_id":{"type":"list","name":"Author","remote":true},"status_id":{"type":"list_status","name":"Status","values":[["New","1"]]},"bad key":{"type":"list","name":"Bad"}};
var allProjects = [["Hub","1"],["\\u00bb [Agent];","2"]];</script>`,
      );
    if (url.pathname === '/issues.json' && url.searchParams.getAll('f[]').includes('broken'))
      return send(422, { errors: ['Broken is invalid'] });
    if (url.pathname === '/issues.json' && mode.related) {
      // Task n was updated at minute n; mode.related lists the tasks of each relation.
      const sets = url.searchParams
        .getAll('f[]')
        .filter((name) => mode.related[name])
        .map((name) => mode.related[name]);
      const ids = Array.from({ length: 200 }, (_, i) => i + 1).filter((id) =>
        sets.every(([from, to]) => id >= from && id <= to),
      );
      if (url.searchParams.get('sort').includes(':desc')) ids.reverse();
      const offset = Number(url.searchParams.get('offset'));
      const limit = Number(url.searchParams.get('limit'));
      return send(200, {
        issues: ids.slice(offset, offset + limit).map((id) => {
          const at = new Date(Date.UTC(2026, 11, 1, 0, id)).toISOString().replace('.000', '');
          return {
            id,
            subject: `Task ${id}`,
            project: { id: 1, name: 'Demo' },
            tracker: { id: 3, name: 'Task' },
            status: { id: 1, name: 'New' },
            done_ratio: 0,
            created_on: at,
            updated_on: at,
            description: 'Not needed',
          };
        }),
        total_count: ids.length,
        offset,
        limit,
      });
    }
    if (url.pathname === '/issues.json') {
      const all = [{ ...issues.get(11), parent: null, spent_hours: 8 }];
      const offset = Number(url.searchParams.get('offset') || 0);
      return send(200, { issues: all.slice(offset, offset + 2), total_count: all.length, offset });
    }
    return send(404, { errors: ['Unknown fixture path'] });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    base: `http://127.0.0.1:${server.address().port}/`,
    mode,
    calls,
    writes,
    logs,
    created,
    issues,
    key,
    async close() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
