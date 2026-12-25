const Traffic = (() => {
  // One row per hour, starting yesterday at 14:30. Columns after visits are
  // mutually exclusive reasons; the chart, ranking and records share this source.
  const msg = (zh, en) => typeof t === 'function' ? t(zh, en) : zh;
  const reasons = () => [
    {
      name: msg('短时高频访问', 'Rapid requests'), page: msg('网站首页', 'Home'),
      why: msg('同一访客在短时间内连续刷新首页，超出了访问次数限制。', 'A visitor refreshed the homepage too often in a short period.'),
      advice: msg('如果正在做推广，可先核对活动时段和访客反馈，确认正常访客是否受到影响。', 'If a campaign is running, compare these times with visitor feedback to check for unintended blocks.')
    },
    {
      name: msg('反复尝试登录', 'Login retries'), page: msg('登录页', 'Login'),
      why: msg('连续多次登录失败后，系统暂时拦截了后续尝试。', 'Several failed sign-ins triggered a temporary block on further attempts.'),
      advice: msg('如果有用户反馈无法登录，可引导他们使用找回密码功能。', 'If users are having trouble signing in, point them to the password reset option.')
    },
    {
      name: msg('重复提交表单', 'Duplicate forms'), page: msg('留言页', 'Feedback'),
      why: msg('短时间内多次收到相同的留言，重复提交已被拦截。', 'Several copies of the same message arrived in quick succession. The duplicates were blocked.'),
      advice: msg('可检查留言成功后是否有明确提示，避免访客误以为提交失败。', 'Check that visitors see a clear confirmation after submitting the form.')
    },
    {
      name: msg('访问受限内容', 'Restricted access'), page: msg('会员中心', 'Members'),
      why: msg('访客没有查看该页面所需的会员权限。', 'The visitor did not have permission to view this members-only page.'),
      advice: msg('如果近期调整过会员权益，可核对页面的可见范围。', 'If membership benefits recently changed, review who can view this page.')
    }
  ];
  const hours = [
    [643, 3, 2, 0, 0], [636, 0, 0, 5, 1], [721, 0, 4, 0, 0], [596, 6, 0, 2, 0],
    [688, 4, 3, 0, 0], [845,13, 0, 0, 3], [737, 0, 6, 0, 0], [583, 3, 0, 2, 0],
    [439, 0, 2, 0, 1], [322, 0, 2, 0, 0], [247, 1, 0, 0, 0], [201, 0, 0, 2, 0],
    [ 97, 0, 0, 0, 0], [114, 0, 0, 0, 1], [135, 2, 0, 0, 0], [253, 0, 4, 0, 0],
    [350, 0, 0, 3, 0], [450, 3, 0, 0, 3], [558, 6, 5, 0, 0], [850, 7, 0, 4, 0],
    [787, 0, 5, 0, 3], [849, 8, 0, 0, 0], [685, 0, 0, 5, 0], [700, 0, 2, 0, 2]
  ];
  const sum = values => values.reduce((a, b) => a + b, 0);
  const num = value => value.toLocaleString('zh-CN');
  const time = hour => String((hour + 14) % 24).padStart(2, '0') + ':30';
  const interval = h => (h < 10 ? msg('昨天 ', 'Yesterday ') : msg('今天 ', 'Today ')) + time(h) + '–' + time(h + 1);
  const times = count => msg(count + ' 次', String(count));
  const bins = hours.map(([visits, ...counts], h) => ({
    h, visits, counts, blocked: sum(counts)
  }));
  const totals = rows => ({
    visits: sum(rows.map(r => r.visits)),
    blocked: sum(rows.map(r => r.blocked)),
    spark: rows.map(r => r.blocked)
  });
  const summary = totals(bins);
  const arrow = '<svg class="ct-arrow" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg>';

  function chart(rows) {
    const { visits, blocked } = totals(rows);
    const n = rows.length;
    const step = 720 / n;
    const x = i => (i + .5) * step;
    const y = r => 160 * (1 - r.visits / 1000);
    const barWidth = n === 24 ? 12 : 24;
    const bars = rows.map((r, i) => {
      const height = r.blocked * 8;
      return `<rect x="${x(i) - barWidth / 2}" y="${160 - height}" width="${barWidth}" height="${height}" rx="3" />`;
    }).join('');
    let line = `M${x(0)} ${y(rows[0])}`;
    for (let i = 1; i < n; i++) {
      const mid = step * i;
      line += ` C${mid} ${y(rows[i-1])} ${mid} ${y(rows[i])} ${x(i)} ${y(rows[i])}`;
    }
    const axes = [0, 1, 2, 3, 4].map(i => `
      <span class="ct-tick" style="top:${i * 25}%">
        <span>${num(1000 - i * 250)}</span><span>${20 - i * 5}</span>
      </span>`).join('');
    const labels = [0, 1, 2, 3, 4, 5, 6].map(i => `
      <span class="ct-label" style="left:${100 * i / 6}%">${!i && n === 24 ? msg('昨 ', '') : ''}${time(24 - n + i * n / 6)}</span>`).join('');
    const last = rows[n-1];
    return `
      <div class="ct-metrics" aria-live="polite" aria-atomic="true">
        <div><span><i class="ct-line-key"></i>${msg('访问总数','Total visits')}</span><strong>${num(visits)}</strong></div>
        <div><span><i class="ct-bar-key"></i>${msg('已拦截','Blocked')}</span><strong>${num(blocked)}</strong></div>
        <div><span>${msg('拦截占比','Block rate')}</span><strong>${(100 * blocked / visits).toFixed(2)}%</strong></div>
      </div>
      <div class="ct-plot" tabindex="0" role="slider" aria-label="${msg('每小时访问总数（左轴）和拦截次数（右轴），按左右键查看','Hourly visits (left) and blocks (right). Use arrow keys to explore.')}"
        aria-valuemin="1" aria-valuemax="${n}" aria-valuenow="${n}" aria-valuetext="${describe(last)}">
        <div aria-hidden="true">${axes}<div class="ct-times">${labels}</div></div>
        <svg class="ct-series" viewBox="0 0 720 160" preserveAspectRatio="none" aria-hidden="true">
          <defs><linearGradient id="ct-visits-fill" x1="0" y1="0" x2="0" y2="1">
            <stop stop-color="#437ff3" stop-opacity=".17"/>
            <stop offset="1" stop-color="#437ff3" stop-opacity=".015"/>
          </linearGradient></defs>
          <path d="${line} L${x(n-1)} 160 H${x(0)} Z" fill="url(#ct-visits-fill)"/>
          <g fill="#159b8a">${bars}</g>
          <path d="${line}" fill="none" stroke="#437ff3" stroke-width="2.6" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
        </svg>
        <div class="ct-hover" hidden aria-hidden="true">
          <span class="ct-guide"></span>
          <div class="ct-tooltip"><b></b><span>${msg('访问总数','Total visits')}<strong></strong></span><span>${msg('已拦截','Blocked')}<strong></strong></span></div>
        </div>
      </div>`;
  }

  function describe(row) {
    return interval(row.h) + msg(`，访问 ${row.visits} 次，拦截 ${row.blocked} 次`, `, ${row.visits} visits, ${row.blocked} blocked`);
  }

  function bindChart(plot, rows) {
    const hover = plot.querySelector('.ct-hover');
    const tip = hover.querySelector('.ct-tooltip');
    const [visits, blocked] = tip.querySelectorAll('strong');
    let index = rows.length - 1;
    function show(i) {
      index = Math.max(0, Math.min(rows.length - 1, i));
      const row = rows[index];
      const position = 100 * (index + .5) / rows.length;
      plot.setAttribute('aria-valuenow', index + 1);
      plot.setAttribute('aria-valuetext', describe(row));
      hover.style.setProperty('--ct-x', position + '%');
      hover.style.setProperty('--ct-y', 100 - row.visits / 10 + '%');
      tip.style.left = `clamp(0px, calc(${position}% ${position < 50 ? '+ 12px' : '- 196px'}), calc(100% - 184px))`;
      tip.querySelector('b').textContent = interval(row.h);
      visits.textContent = num(row.visits);
      blocked.textContent = num(row.blocked);
      hover.hidden = false;
    }
    function point(event) {
      const box = plot.getBoundingClientRect();
      if (box.width) show(Math.floor(rows.length * (event.clientX - box.left) / box.width));
    }
    const hide = () => { hover.hidden = true; };
    plot.addEventListener('pointermove', point);
    plot.addEventListener('click', point);
    plot.addEventListener('pointerleave', event => { if (event.pointerType !== 'touch') hide(); });
    plot.addEventListener('pointercancel', hide);
    plot.addEventListener('focus', () => show(index));
    plot.addEventListener('blur', hide);
    plot.addEventListener('keydown', event => {
      const to = { ArrowLeft: index - 1, ArrowDown: index - 1, ArrowRight: index + 1, ArrowUp: index + 1, Home: 0, End: rows.length - 1 };
      if (event.key === 'Escape') hide();
      if (!Object.hasOwn(to, event.key)) return;
      event.preventDefault();
      show(to[event.key]);
    });
  }

  function ranking(rows) {
    const total = totals(rows).blocked;
    const stats = reasons().map(({name}, i) => ({ name, count: sum(rows.map(r => r.counts[i])) }));
    return stats.sort((a, b) => b.count - a.count).map(({name, count}) => {
      const percent = (100 * count / total).toFixed(1);
      return `<li><div><strong>${name}</strong><span>${times(count)}</span><span>${percent}%</span></div>
        <div class="ct-track"><span style="width:${percent}%"></span></div></li>`;
    }).join('');
  }

  const pageSize = 5;
  function records(rows, filter, page) {
    const types = reasons();
    const groups = rows.slice().reverse().flatMap(row => types.flatMap((reason, i) =>
      row.counts[i] && (filter === 'all' || filter === String(i))
        ? [{ ...reason, h: row.h, count: row.counts[i] }] : []));
    const items = groups.slice(page * pageSize, (page + 1) * pageSize);
    const total = sum(groups.map(g => g.count));
    return {
      pages: Math.ceil(groups.length / pageSize),
      count: msg(`${groups.length} 组，共 ${total} 次`, `${groups.length} groups · ${total} blocked`),
      html: items.map(g => `
        <details class="ct-record">
          <summary class="ct-row">
            <span class="ct-when">${interval(g.h)}</span><span class="ct-page">${g.page}</span>
            <strong class="ct-reason">${g.name}</strong><span class="ct-count">${times(g.count)}<span class="ct-mobile-unit">${msg('', ' blocked')}</span></span>
            <span class="ct-more"><span>${msg('详情','Details')}</span>${arrow}</span>
          </summary>
          <div class="ct-explanation"><p><b>${msg('拦截说明','Why')}</b>${g.why}</p><p><b>${msg('建议','Tip')}</b>${g.advice}</p></div>
        </details>`).join('')
    };
  }

  function render() {
    const first = records(bins, 'all', 0);
    return `<div class="ct-traffic">
      <div class="ct-top">
        <section class="ct-panel ct-trend">
          <div class="ct-head">
            <h2>${msg('访问趋势','Traffic trends')}</h2>
            <div class="ct-period" role="group" aria-label="${msg('本页统计时段','Time range')}">
              <button type="button" data-ct-range="6" aria-pressed="false">${msg('近 6 小时','Last 6h')}</button>
              <button type="button" data-ct-range="24" aria-pressed="true">${msg('近 24 小时','Last 24h')}</button>
            </div>
          </div>
          <div class="ct-chart">${chart(bins)}</div>
        </section>
        <section class="ct-panel ct-rank">
          <div class="ct-head"><h2>${msg('拦截原因','Block reasons')}</h2><span class="ct-range-label">${msg('近 24 小时','Last 24h')}</span></div>
          <ol class="ct-ranking">${ranking(bins)}</ol>
        </section>
      </div>
      <section class="ct-panel ct-records">
        <div class="ct-head">
          <h2>${msg('拦截记录','Block log')}</h2>
          <label class="ct-select"><select aria-label="${msg('按拦截原因筛选记录','Filter records by reason')}">
            <option value="all">${msg('全部原因','All reasons')}</option>${reasons().map((r, i) => `<option value="${i}">${r.name}</option>`).join('')}
          </select>${arrow}</label>
        </div>
        <p class="ct-note"><span class="ct-range-label">${msg('近 24 小时','Last 24h')}</span>${msg('，每小时内的同类记录合并为一组。',' · Grouped by hour and reason.')}</p>
        <div class="ct-row ct-columns" aria-hidden="true"><span>${msg('时段','Time')}</span><span>${msg('涉及页面','Page')}</span><span>${msg('拦截原因','Reason')}</span><span>${msg('拦截次数','Blocked')}</span></div>
        <div class="ct-list">${first.html}</div>
        <div class="ct-controls">
          <span class="ct-total" role="status">${first.count}</span>
          <div class="ct-pages">
            <button type="button" data-ct-step="-1" aria-label="${msg('上一页','Previous page')}" aria-disabled="true">${arrow}</button>
            <span class="ct-index" aria-live="polite">1 / ${first.pages}</span>
            <button type="button" data-ct-step="1" aria-label="${msg('下一页','Next page')}" aria-disabled="false">${arrow}</button>
          </div>
        </div>
      </section>
    </div>`;
  }

  function init(container) {
    const root = container.querySelector('.ct-traffic');
    if (!root || root.dataset.ctReady) return;
    root.dataset.ctReady = '1';
    const find = sel => root.querySelector(sel);
    const filter = find('.ct-select select');
    const ranges = root.querySelectorAll('[data-ct-range]');
    const steps = root.querySelectorAll('[data-ct-step]');
    let rows = bins;
    let page = 0;
    function updateList(next = 0) {
      page = next;
      const result = records(rows, filter.value, page);
      find('.ct-list').innerHTML = result.html;
      find('.ct-total').textContent = result.count;
      find('.ct-index').textContent = `${page + 1} / ${result.pages}`;
      steps[0].setAttribute('aria-disabled', page === 0);
      steps[1].setAttribute('aria-disabled', page + 1 === result.pages);
    }
    bindChart(find('.ct-plot'), rows);
    filter.addEventListener('change', () => updateList());
    steps.forEach(button => button.addEventListener('click', () => {
      if (button.getAttribute('aria-disabled') !== 'true') updateList(page + Number(button.dataset.ctStep));
    }));
    ranges.forEach(button => button.addEventListener('click', () => {
      if (button.getAttribute('aria-pressed') === 'true') return;
      ranges.forEach(b => b.setAttribute('aria-pressed', b === button));
      rows = bins.slice(-Number(button.dataset.ctRange));
      root.querySelectorAll('.ct-range-label').forEach(label => { label.textContent = button.textContent; });
      find('.ct-chart').innerHTML = chart(rows);
      bindChart(find('.ct-plot'), rows);
      find('.ct-ranking').innerHTML = ranking(rows);
      updateList();
    }));
  }

  return { render, init, summary };
})();
