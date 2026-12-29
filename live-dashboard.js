/* Live database adapter. app.js remains the explicitly labelled offline preview. */
(() => {
  'use strict';
  window.PULSE_LIVE_ACTIVE = true;
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const state = { minutes: 60, summary: null, services: [], tenants: [], events: [], timeseries: null, connected: false, busy: false, zoom: 1, panX: 0, panY: 0, activeService: 'all' };
  let heartbeatFrame = 0, heartbeatPreviousCount = null, heartbeatPulseAt = 0;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
  const n = value => Number.isFinite(Number(value)) ? Number(value) : 0;
  const fmt = (value, digits = 1) => value == null ? '—' : Number(value).toLocaleString(undefined, { maximumFractionDigits: digits });
  const serviceLabel = row => String(row?.service || row?.route || 'Unmatched HTTP route').trim() || 'Unmatched HTTP route';
  const colors = ['#79e9db', '#92b8ff', '#c6a8ff', '#ffc17d', '#89d5ff', '#ff8eaa', '#b4e889', '#d3a2dc'];
  const colorFor = (name, index = 0) => colors[[...String(name)].reduce((sum, ch) => sum + ch.charCodeAt(0), index) % colors.length];

  async function get(path) {
    const response = await fetch(path, { headers: { Accept: 'application/json' }, cache: 'no-store' });
    if (!response.ok) throw new Error(`PULSE API ${response.status} at ${path}`);
    return response.json();
  }
  async function refresh() {
    if (state.busy || document.hidden) return;
    state.busy = true;
    try {
      const query = `window_minutes=${state.minutes}`;
      const [summary, services, tenants, events, timeseries] = await Promise.all([
        get(`/api/live/overview?${query}`), get(`/api/live/services?${query}`),
        get(`/api/live/tenants?${query}`), get(`/api/live/requests?${query}&limit=500`),
        get(`/api/live/timeseries?${query}&buckets=24`)
      ]);
      state.summary = summary;
      state.services = (services.services || []).map((item, i) => ({ ...item, service: serviceLabel(item), color: colorFor(serviceLabel(item), i) }));
      state.tenants = (tenants.tenants || []).map(item => ({ ...item, id: String(item.id || 'Observed tenant') }));
      state.events = (events.requests || []).map(item => ({ ...item, service: serviceLabel(item) }));
      state.timeseries = timeseries;
      state.connected = true;
      renderAll();
      document.body.classList.remove('live-pending');
      document.body.classList.add('live-connected');
    } catch (error) {
      state.connected = false;
      document.body.classList.remove('live-pending', 'live-connected');
      document.body.classList.add('live-offline');
      showOffline(error);
    } finally {
      state.busy = false;
    }
  }
  function ribbon() {
    let el = $('#live-ribbon');
    if (!el) {
      el = document.createElement('div');
      el.id = 'live-ribbon';
      el.className = 'live-ribbon';
      const heading = $('.page-heading');
      if (heading) heading.insertAdjacentElement('afterend', el);
    }
    return el;
  }
  function showOffline(error) {
    ribbon().innerHTML = `<span class="live-ribbon-dot offline"></span><strong>PREVIEW MODE</strong><span>Live API unavailable. The dashboard below is the original local demo; its values are not production telemetry.</span><small>${esc(error.message)}</small>`;
    const check = $('#model-check');
    if (check) check.textContent = 'PREVIEW · BACKEND OFFLINE';
  }
  function renderRibbon() {
    const total = n(state.summary.requests);
    const stamp = state.summary.last_seen ? new Date(state.summary.last_seen).toLocaleTimeString() : 'no requests observed';
    ribbon().innerHTML = `<span class="live-ribbon-dot"></span><strong>LIVE DATABASE</strong><span>${fmt(total, 0)} real request${total === 1 ? '' : 's'} · ${state.minutes} min window</span><small>last event ${esc(stamp)} · route labels come from FastAPI route templates</small>`;
  }
  function renderChrome() {
    const mode = $('.mode');
    if (mode) mode.innerHTML = '<span class="live-dot"></span> LIVE TELEMETRY';
    const chip = $('.side-bottom .live-chip span:nth-child(2)');
    if (chip) chip.textContent = 'DATABASE CONNECTED';
    const localDemo = $('.profile small');
    if (localDemo) localDemo.textContent = 'Live API · persistent request events';
    const hero = $('.page-heading .subhead');
    if (hero) hero.textContent = 'Measure real API requests, response times, service routes, and observed tenant IDs as traffic arrives.';
    const eye = $('.page-heading .eyebrow');
    if (eye) eye.innerHTML = '<span class="pulse-line"></span> LIVE REQUEST TELEMETRY <span class="eyebrow-muted">· DATABASE CONNECTED</span>';
    const heading = $('.organism-panel .panel-head h2');
    if (heading) heading.textContent = 'Observed service constellation';
    const view = $('#view-mode');
    if (view) {
      view.innerHTML = '<option value="requests">Request volume</option><option value="latency">P95 latency</option><option value="errors">5xx error rate</option>';
      view.value = state.view || 'requests';
      view.onchange = () => { state.view = view.value; drawMap(); };
    }
    const filter = $('#workload-filter');
    if (filter) {
      filter.innerHTML = '<option value="all">All observed routes</option>' + state.services.map(s => `<option value="${esc(s.service)}">${esc(s.service)}</option>`).join('');
      filter.value = state.activeService;
      filter.onchange = () => { state.activeService = filter.value; drawMap(); };
    }
    const enter = $('#enter-btn');
    if (enter) {
      enter.innerHTML = '<span class="button-pulse"></span> Record a real API request <span>↗</span>';
      enter.onclick = async () => {
        enter.disabled = true;
        try { await fetch('/api/demo/ping', { cache: 'no-store' }); await refresh(); }
        catch (error) { showOffline(error); }
        finally { enter.disabled = false; };
      };
    }
    const reset = $('#reset-btn');
    if (reset) { reset.textContent = '↻  Refresh live data'; reset.onclick = refresh; }
    const footerCheck = $('#model-check');
    if (footerCheck) footerCheck.textContent = 'LIVE API · CONNECTED';
    const footerMeta = $('.page-footer > span:nth-child(2)');
    if (footerMeta) footerMeta.innerHTML = 'LIVE REQUEST DATA <i>|</i> <span id="footer-time">LOCAL SESSION</span> <i>|</i> <span id="model-check">LIVE API CONNECTED</span>';
    const allocationTitle = $('#allocation')?.closest('.mini-panel')?.querySelector('h2');
    if (allocationTitle) allocationTitle.textContent = 'Observed route mix';
    const labIntro = $('.lab-intro p');
    if (labIntro) labIntro.textContent = 'Browser cache and request-dedup trials run on this device. They are separate from server telemetry and do not claim production savings.';
    const labBase = $('.lab-intro strong');
    if (labBase) labBase.textContent = 'Browser experiment bench · isolated from live API data';
  }
  function renderHeartbeat() {
    const box = $('#heartbeat-console');
    const line = $('#heartbeat-trace');
    const glow = $('#heartbeat-trace-glow');
    const beacon = $('#heartbeat-beacon');
    if (!box || !line || !glow || !beacon || !state.summary) return;
    const summary = state.summary;
    const requests = n(summary.requests);
    const rate = n(summary.requests_per_second);
    const p95 = summary.p95_latency_ms == null ? null : n(summary.p95_latency_ms);
    if (heartbeatPreviousCount == null || requests > heartbeatPreviousCount) heartbeatPulseAt = performance.now();
    heartbeatPreviousCount = requests;
    box.classList.toggle('is-idle', requests === 0);
    box.classList.toggle('is-slow', (p95 != null && p95 >= 1000) || n(summary.errors_5xx) > 0);
    box.classList.toggle('is-elevated', p95 != null && p95 >= 350 && p95 < 1000 && !n(summary.errors_5xx));
    const stateLabel = n(summary.errors_5xx) ? 'ERROR SIGNAL DETECTED' : p95 >= 1000 ? 'SLOW RESPONSE' : p95 >= 350 ? 'LATENCY RISING' : requests ? 'LIVE RHYTHM' : 'WAITING FOR TRAFFIC';
    $('#heartbeat-state').textContent = stateLabel;
    $('#heartbeat-rps').innerHTML = `${fmt(rate, 3)} <small>req/s</small>`;
    $('#heartbeat-p95').textContent = p95 == null ? '-- ms' : `${fmt(p95, 2)} ms`;
    $('#heartbeat-caption').textContent = requests ? 'Pulse cadence follows observed throughput; taller peaks flag slower responses.' : 'No request events in this window. The trace stays quiet until traffic arrives.';
    $('#heartbeat-last-event').textContent = summary.last_seen ? `LAST EVENT ${new Date(summary.last_seen).toLocaleTimeString()}` : 'NO REQUESTS YET';

    if (!heartbeatFrame) {
      const sample = (now) => {
        const latest = state.summary;
        if (!latest) { heartbeatFrame = 0; return; }
        const total = n(latest.requests), currentRate = n(latest.requests_per_second);
        const currentP95 = latest.p95_latency_ms == null ? 0 : n(latest.p95_latency_ms);
        const interval = Math.max(370, Math.min(1800, 1500 / (1 + Math.log10(1 + currentRate * 60))));
        const spacing = Math.max(82, Math.min(300, 300 / (1 + Math.log10(1 + currentRate * 60) * .62)));
        const amplitude = total ? Math.min(44, 18 + Math.max(0, currentP95 - 120) / 45 + Math.min(5, n(latest.errors_5xx)) * 3) : 0;
        const shift = ((now / interval) * spacing) % spacing;
        const shape = [[-27,0],[-17,0],[-13,-4],[-9,5],[-5,0],[0,-amplitude],[4,23],[9,-7],[14,4],[20,0],[27,0]];
        const valueAt = (distance) => {
          if (!amplitude) return 0;
          for (let i = 1; i < shape.length; i++) {
            if (distance <= shape[i][0]) {
              const [x0,y0] = shape[i-1], [x1,y1] = shape[i];
              return y0 + (y1-y0) * ((distance-x0)/(x1-x0));
            }
          }
          return 0;
        };
        let d = '';
        for (let x = 0; x <= 1200; x += 5) {
          const distance = ((x + shift + spacing / 2) % spacing) - spacing / 2;
          const y = 62 + valueAt(distance);
          d += `${x ? 'L' : 'M'}${x} ${y.toFixed(1)} `;
        }
        line.setAttribute('d', d);
        glow.setAttribute('d', d);
        const flash = heartbeatPulseAt && now - heartbeatPulseAt < 620;
        beacon.setAttribute('cx', flash ? String(1152 + (now-heartbeatPulseAt)/620*38) : '1190');
        beacon.setAttribute('cy', String(62 + valueAt(0)));
        beacon.style.opacity = total ? '1' : '.5';
        heartbeatFrame = window.requestAnimationFrame(sample);
      };
      heartbeatFrame = window.requestAnimationFrame(sample);
    }
  }

  function renderMetrics() {
    const m = state.summary;
    const values = [
      ['OBSERVED REQUESTS', fmt(m.requests, 0), 'events', `last ${state.minutes} min`],
      ['P95 RESPONSE TIME', m.p95_latency_ms == null ? '—' : `${fmt(m.p95_latency_ms, 2)} ms`, 'server observed', `${fmt(m.avg_latency_ms, 2)} ms mean`],
      ['HTTP 5XX RATE', `${fmt(m.error_rate_pct, 2)}%`, 'of observed requests', `${fmt(m.errors_5xx, 0)} server errors`],
      ['REQUEST THROUGHPUT', fmt(m.requests_per_second, 3), 'req / sec', 'window average'],
      ['ROUTES / SERVICES', fmt(m.services_seen, 0), 'observed labels', 'FastAPI route names'],
      ['TENANTS SEEN', fmt(m.tenants_seen, 0), 'identified tenants', 'X-Tenant-ID only']
    ];
    $('#metrics-strip').innerHTML = values.map((item, index) => `<div class="metric"><div class="metric-label">${item[0]} <span class="metric-change ${index === 2 && n(m.errors_5xx) ? 'warn' : ''}">●</span></div><div class="metric-value">${item[1]}</div><div class="metric-unit">${item[2]} <span style="color:#7182a4">· ${item[3]}</span></div></div>`).join('');
    const p95 = n(m.p95_latency_ms);
    const score = m.requests ? Math.max(0, Math.min(100, Math.round(100 - Math.min(70, n(m.error_rate_pct) * 8) - Math.min(30, Math.max(0, p95 - 250) / 40)))) : null;
    $('#health-score').innerHTML = `${score == null ? '—' : score}<small>/100</small>`;
    $('#health-caption').textContent = score == null ? 'Waiting for request events' : `Based on ${fmt(m.requests, 0)} observed responses`;
    $('#health-bar').style.width = `${score ?? 0}%`;
    $('#health-ring').style.strokeDashoffset = score == null ? 270 : 270 * (1 - score / 100);
    const tag = $('.health-tag');
    if (tag) tag.textContent = score == null ? 'NO TRAFFIC' : score > 85 ? 'STABLE' : score > 60 ? 'WATCH' : 'DEGRADED';
    $('#anomaly-note').textContent = `${fmt(m.errors_5xx, 0)} observed 5xx errors`;
  }
  function buildSignals() {
    const signals = [];
    for (const service of state.services) {
      if (n(service.errors_5xx)) signals.push({ severity: 'high', category: 'requests', title: 'Observed server errors', target: service.service, detail: `${fmt(service.errors_5xx, 0)} responses returned HTTP 5xx (${fmt(service.error_rate_pct, 2)}% of this route's observed traffic).`, evidence: `${fmt(service.requests, 0)} requests · ${service.route || 'route label available in API'}` });
      if (n(service.p95_latency_ms) > 1000) signals.push({ severity: 'medium', category: 'requests', title: 'Slow observed route', target: service.service, detail: `The measured p95 response time is ${fmt(service.p95_latency_ms, 2)} ms in this window.`, evidence: `${fmt(service.requests, 0)} requests · ${service.errors_5xx} HTTP 5xx` });
    }
    return signals;
  }
  function renderSignals() {
    const signals = buildSignals();
    $('#insight-count').textContent = signals.length;
    const top = signals[0];
    $('#top-insight').innerHTML = top ? `<div class="signal-item ${top.severity === 'high' ? '' : 'medium'}"><strong>${esc(top.title)} · ${esc(top.target)}</strong><p>${esc(top.detail)}</p><small>${esc(top.evidence)}</small></div>` : `<div class="signal-item medium"><strong>${state.summary.requests ? 'No threshold crossings' : 'Waiting for real traffic'}</strong><p>${state.summary.requests ? 'No server errors or routes above the 1,000 ms p95 review threshold in this window.' : 'The database is empty. Send normal API traffic or select “Record a real API request”.'}</p><small>${fmt(state.summary.requests, 0)} observed requests · ${state.minutes} min</small></div>`;
    const sev = $('#severity-filter')?.value || 'all';
    const cat = $('#category-filter')?.value || 'all';
    const filtered = signals.filter(s => (sev === 'all' || s.severity === sev) && (cat === 'all' || cat === 'requests'));
    $('#waste-summary').innerHTML = `<div class="summary-tile"><span>OBSERVED SIGNALS</span><strong>${signals.length}</strong><small>derived from HTTP status and response times</small></div><div class="summary-tile"><span>REQUEST WINDOW</span><strong>${fmt(state.summary.requests, 0)}</strong><small>real database events · ${state.minutes} minutes</small></div><div class="summary-tile"><span>INSTRUMENTATION</span><strong>HTTP</strong><small>request body, IP and energy are not stored</small></div>`;
    $('#insight-list').innerHTML = filtered.length ? filtered.map(signal => `<article class="insight-card panel"><div><div class="insight-top"><span class="severity ${signal.severity}">${signal.severity.toUpperCase()} OBSERVATION</span><span class="category-tag">${esc(signal.category)} · ${esc(signal.target)}</span></div><h3>${esc(signal.title)}</h3><p>${esc(signal.detail)}</p><div class="evidence-grid"><span class="evidence-chip">${esc(signal.evidence)}</span><span class="evidence-chip">Source: persisted HTTP telemetry</span></div><p style="margin-top:11px"><b style="color:#c9d9d0;font-weight:500">Next step:</b> inspect this route's handler and downstream traces. Cost/energy savings are not inferred from request latency.</p></div><div class="insight-impact"><strong>${esc(signal.target)}</strong><small>observed route label</small></div></article>`).join('') : `<div class="panel live-empty">${state.summary.requests ? 'No actual HTTP error or slow-route signals match these filters.' : 'No request rows are stored yet. Traffic appears here after a request reaches the instrumented FastAPI app.'}</div>`;
  }
  function renderAllocation() {
    const total = Math.max(1, state.services.reduce((sum, service) => sum + n(service.requests), 0));
    $('#allocation').innerHTML = state.services.length ? state.services.map(service => {
      const share = n(service.requests) / total * 100;
      return `<div class="allocation-row"><span><i style="background:${service.color}"></i>${esc(service.service)}</span><b>${fmt(share, 1)}%</b><div class="allocation-track"><i style="width:${share}%;background:${service.color}"></i></div></div>`;
    }).join('') : '<div class="live-empty">No services observed in this window.</div>';
  }
  function renderTenantBars() {
    const list = state.tenants.slice(0, 12);
    $('#tenant-bars').innerHTML = list.length ? list.map(tenant => `<button class="tenant-bar live-tenant" data-live-tenant="${esc(tenant.id)}" title="${esc(tenant.id)} · ${fmt(tenant.requests, 0)} real requests"><span>${esc(tenant.id)}</span><i style="width:${Math.max(4, n(tenant.requests) / Math.max(1, n(list[0].requests)) * 100)}%"></i><b>${fmt(tenant.requests, 0)}</b></button>`).join('') : '<div class="live-empty">No X-Tenant-ID headers were observed. Tenant identity is never guessed from IP addresses.</div>';
    $$('.live-tenant').forEach(button => button.onclick = () => {
      const input = $('#tenant-filter');
      if (input) { input.value = button.dataset.liveTenant; input.dispatchEvent(new Event('input')); }
      document.querySelector('.organism-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }
  function canvasSize() {
    const canvas = $('#ecosystem');
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(rect.width * dpr) || canvas.height !== Math.round(rect.height * dpr)) {
      canvas.width = Math.round(rect.width * dpr); canvas.height = Math.round(rect.height * dpr);
    }
    const ctx = canvas.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { canvas, ctx, width: rect.width, height: rect.height };
  }
  function makeMapNodes(width, height) {
    const cx = width / 2 + state.panX, cy = height / 2 + state.panY, scale = state.zoom;
    const root = { id: 'PULSE request stream', kind: 'root', x: cx, y: cy, r: 16 };
    const services = state.services.filter(service => state.activeService === 'all' || state.activeService === service.service);
    const nodes = [root], serviceNodes = [];
    services.forEach((service, index) => {
      const angle = -Math.PI / 2 + index * Math.PI * 2 / Math.max(1, services.length);
      const radius = Math.min(width, height) * .28 * scale;
      const node = { ...service, kind: 'service', x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius * .64, r: Math.min(17, 7 + Math.log2(n(service.requests) + 1)), color: service.color };
      nodes.push(node); serviceNodes.push(node);
      const associated = state.events.filter(event => event.service === service.service && event.tenant_id).reduce((set, event) => set.add(event.tenant_id), new Set());
      [...associated].slice(0, 18).forEach((tenantId, j, list) => {
        const spread = (j - (list.length - 1) / 2) * .055;
        const a = angle + spread, leafRadius = radius * 1.43;
        const tenant = state.tenants.find(item => item.id === tenantId);
        nodes.push({ kind: 'tenant', id: tenantId, name: tenantId, x: cx + Math.cos(a) * leafRadius, y: cy + Math.sin(a) * leafRadius * .64, r: 2.7, color: '#9be5d5', requests: n(tenant?.requests), service: service.service });
      });
    });
    return { root, serviceNodes, nodes };
  }
  function drawMap() {
    const sized = canvasSize(); if (!sized) return;
    const { canvas, ctx, width, height } = sized;
    ctx.clearRect(0, 0, width, height);
    const map = makeMapNodes(width, height), { root, serviceNodes, nodes } = map;
    const glow = ctx.createRadialGradient(root.x, root.y, 3, root.x, root.y, Math.min(width, height) * .46);
    glow.addColorStop(0, '#80e9db1d'); glow.addColorStop(.48, '#8294ff0c'); glow.addColorStop(1, '#8294ff00');
    ctx.fillStyle = glow; ctx.fillRect(0, 0, width, height);
    // Quiet background stars and connected constellations are decoration only; node size/color use observed API data.
    for (let i = 0; i < 78; i++) {
      const x = ((i * 73 + 19) % 997) / 997 * width, y = ((i * 131 + 37) % 991) / 991 * height;
      ctx.globalAlpha = .2 + (i % 4) * .09; ctx.fillStyle = i % 5 === 0 ? '#c4b4ff' : '#a5d9f3';
      ctx.beginPath(); ctx.arc(x, y, .55 + i % 3 * .18, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    serviceNodes.forEach(node => {
      ctx.beginPath(); ctx.moveTo(root.x, root.y);
      ctx.quadraticCurveTo((root.x + node.x) / 2 + (node.y - root.y) * .1, (root.y + node.y) / 2 - (node.x - root.x) * .1, node.x, node.y);
      ctx.strokeStyle = `${node.color}99`; ctx.lineWidth = 1.1; ctx.stroke();
      nodes.filter(item => item.kind === 'tenant' && item.service === node.service).forEach(tenant => {
        ctx.beginPath(); ctx.moveTo(node.x, node.y); ctx.lineTo(tenant.x, tenant.y); ctx.strokeStyle = '#8ed9e32c'; ctx.lineWidth = .65; ctx.stroke();
      });
    });
    ctx.save(); ctx.translate(root.x, root.y); ctx.rotate(-.22); ctx.setLineDash([2, 7]); ctx.strokeStyle = '#b7bdff63'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.ellipse(0, 0, 38, 14, 0, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); ctx.restore();
    nodes.forEach(node => {
      if (node.kind === 'root') {
        ctx.beginPath(); ctx.arc(node.x, node.y, 26, 0, Math.PI * 2); ctx.fillStyle = '#6c98ff13'; ctx.fill();
        ctx.beginPath(); ctx.arc(node.x, node.y, 15, 0, Math.PI * 2); ctx.fillStyle = '#14283b'; ctx.fill(); ctx.strokeStyle = '#9be7ee'; ctx.lineWidth = 1.4; ctx.stroke();
        ctx.beginPath(); ctx.arc(node.x, node.y, 4, 0, Math.PI * 2); ctx.fillStyle = '#dcfff7'; ctx.shadowColor = '#75e8e0'; ctx.shadowBlur = 13; ctx.fill(); ctx.shadowBlur = 0;
        ctx.font = '9px Consolas,monospace'; ctx.fillStyle = '#afc2d7'; ctx.textAlign = 'center'; ctx.fillText(`${fmt(state.summary.requests, 0)} observed`, node.x, node.y + 39);
        return;
      }
      const active = node.kind === 'service' && n(node.errors_5xx) > 0;
      ctx.beginPath(); ctx.arc(node.x, node.y, node.r, 0, Math.PI * 2);
      ctx.fillStyle = node.kind === 'tenant' ? node.color : '#101a2d'; ctx.fill();
      ctx.strokeStyle = active ? '#ff8eaa' : node.color; ctx.lineWidth = node.kind === 'service' ? 1.5 : .6; ctx.stroke();
      if (node.kind === 'service') {
        ctx.beginPath(); ctx.arc(node.x, node.y, 2.4, 0, Math.PI * 2); ctx.fillStyle = active ? '#ff8eaa' : node.color; ctx.fill();
        ctx.font = '9px Consolas,monospace'; ctx.textAlign = 'center'; ctx.fillStyle = '#c4d0e0';
        const label = node.service.length > 27 ? node.service.slice(0, 25) + '…' : node.service;
        ctx.fillText(label, node.x, node.y - 16);
        ctx.font = '8px Consolas,monospace'; ctx.fillStyle = active ? '#ff9dac' : '#8396b2';
        ctx.fillText(`${fmt(node.requests, 0)} req · p95 ${fmt(node.p95_latency_ms, 0)} ms`, node.x, node.y + 23);
      }
    });
    const hud = $('.canvas-hud');
    if (hud) hud.innerHTML = '<span><i class="legend efficient"></i> OBSERVED ROUTE</span><span><i class="legend waste"></i> ROUTE WITH 5XX</span><span><i class="legend idle"></i> IDENTIFIED TENANT</span>';
    const footer = $('.organism-footer .system-meta');
    if (footer) footer.innerHTML = `<span class="meta-ring"></span><div><strong>${state.services.length ? 'Persisted request routes' : 'Waiting for API traffic'} <span class="healthy-text">● LIVE</span></strong><small>${state.services.length} observed labels · ${state.tenants.length} tenant IDs · ${fmt(state.summary.requests, 0)} events in window</small></div>`;
  }
  function renderTenantsAndWorkload() {
    renderAllocation(); renderTenantBars();
    const search = $('#tenant-filter');
    if (search) {
      search.placeholder = 'Filter observed tenant ID';
      search.oninput = () => drawMap();
    }
    drawMap();
  }
  function renderAnalytics() {
    const canvas = $('#cpu-chart');
    if (canvas) {
      const rect = canvas.getBoundingClientRect();
      if (rect.width && rect.height) {
        const dpr = Math.min(2, window.devicePixelRatio || 1); canvas.width = rect.width * dpr; canvas.height = rect.height * dpr;
        const ctx = canvas.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const width = rect.width, height = rect.height, pad = 25;
        ctx.clearRect(0, 0, width, height);
        const entries = Object.entries(state.timeseries?.series || {}), max = Math.max(1, ...entries.flatMap(([, bins]) => bins.map(x => x.requests)));
        for (let i = 0; i < 4; i++) { const y = pad + i * (height - pad * 2) / 3; ctx.strokeStyle = '#26334d'; ctx.beginPath(); ctx.moveTo(pad, y); ctx.lineTo(width - 5, y); ctx.stroke(); ctx.fillStyle = '#8592ad'; ctx.font = '8px Consolas,monospace'; ctx.fillText(fmt(max * (1 - i / 3), 0), 2, y + 3); }
        entries.forEach(([label, bins], j) => { ctx.beginPath(); bins.forEach((bin, i) => { const x = pad + i * (width - pad - 10) / Math.max(1, bins.length - 1), y = height - pad - n(bin.requests) / max * (height - pad * 2); if (!i) ctx.moveTo(x, y); else ctx.lineTo(x, y); }); ctx.strokeStyle = colorFor(label, j); ctx.lineWidth = 1.7; ctx.stroke(); });
        ctx.fillStyle = '#8592ad'; ctx.font = '8px Consolas,monospace'; ctx.fillText(`${state.minutes} min ago`, pad, height - 3); ctx.textAlign = 'right'; ctx.fillText('now', width - 5, height - 3); ctx.textAlign = 'left';
      }
    }
    const title = $('#cpu-chart')?.closest('.chart-panel')?.querySelector('h2'); if (title) title.textContent = 'Requests by service';
    const unit = $('#cpu-chart')?.closest('.chart-panel')?.querySelector('.unit-label'); if (unit) unit.textContent = 'OBSERVED REQUESTS / 2.5 MIN INTERVAL';
    const maxTenant = Math.max(1, ...state.tenants.map(t => n(t.requests)));
    $('#heatmap').innerHTML = state.tenants.length ? state.tenants.slice(0, 80).map(t => `<div class="heat-cell" style="--o:${.14 + n(t.requests) / maxTenant * .8}" title="${esc(t.id)} · ${fmt(t.requests, 0)} observed requests"></div>`).join('') : '<div class="live-empty">No caller-provided X-Tenant-ID values observed.</div>';
    $('#database-chart').innerHTML = '<div class="live-empty">Database query timings are not inferred from HTTP duration. Add database instrumentation through the telemetry batch endpoint to display query activity.</div>';
    $('#util-chart').innerHTML = '<div class="live-empty">CPU, memory, and instance utilization are not available from request middleware. Connect an infrastructure agent to add those measurements.</div>';
    $('#footprint-chart').innerHTML = '<div class="live-empty">Provider cost and electricity use are not measured by HTTP request telemetry. Connect cloud billing and host energy sources before showing those values.</div>';
    const footprintTitle = $('#footprint-chart')?.closest('.chart-panel')?.querySelector('h2'); if (footprintTitle) footprintTitle.textContent = 'Cost and energy integrations';
    const footprintTag = $('#footprint-chart')?.closest('.chart-panel')?.querySelector('.estimate-tag'); if (footprintTag) footprintTag.textContent = 'NOT MEASURED · CONNECT PROVIDER DATA';
  }
  function renderReport() {
    const m = state.summary;
    $('#report-content').innerHTML = `<div class="report-head"><div><div class="eyebrow">PULSE · LIVE TELEMETRY REPORT</div><h2>Observed API traffic</h2><p>Persistent request event database · last ${state.minutes} minutes</p></div><div class="report-date">UPDATED<br>${new Date().toLocaleString()}</div></div><div class="report-metrics"><div class="report-metric"><small>OBSERVED REQUESTS</small><strong>${fmt(m.requests, 0)}</strong></div><div class="report-metric"><small>MEAN RESPONSE</small><strong>${m.avg_latency_ms == null ? '—' : `${fmt(m.avg_latency_ms, 2)} ms`}</strong></div><div class="report-metric"><small>P95 RESPONSE</small><strong>${m.p95_latency_ms == null ? '—' : `${fmt(m.p95_latency_ms, 2)} ms`}</strong></div><div class="report-metric"><small>HTTP 5XX</small><strong>${fmt(m.errors_5xx, 0)} (${fmt(m.error_rate_pct, 2)}%)</strong></div></div><section class="report-section"><h3>Observed services and routes</h3><ul>${state.services.length ? state.services.map(service => `<li><b>${esc(service.service)}</b>: ${fmt(service.requests, 0)} requests; ${fmt(service.avg_latency_ms, 2)} ms mean; ${fmt(service.p95_latency_ms, 2)} ms p95; ${fmt(service.errors_5xx, 0)} HTTP 5xx. Route templates: ${esc((service.routes || []).map(route => route.route).join(', '))}</li>`).join('') : '<li>No real requests have reached the instrumented API in this window.</li>'}</ul></section><section class="report-section"><h3>Data boundaries</h3><p class="report-note">Request count, status, route, tenant header, and server-observed response time come from persisted events. This middleware does not claim per-route CPU, memory, cloud cost, electricity, or database query timings. Request bodies and client IP addresses are not stored.</p></section>`;
  }
  function runQuery(question) {
    const query = question.toLowerCase();
    const slow = state.services.slice().sort((a, b) => n(b.p95_latency_ms) - n(a.p95_latency_ms))[0];
    const error = state.services.slice().sort((a, b) => n(b.errors_5xx) - n(a.errors_5xx))[0];
    if (!state.summary.requests) return 'No live request rows are stored yet. Normal API requests are captured automatically; use “Record a real API request” to verify the pipeline.';
    if (query.includes('error') || query.includes('5xx')) return error?.errors_5xx ? `${error.service} has ${fmt(error.errors_5xx, 0)} observed HTTP 5xx responses (${fmt(error.error_rate_pct, 2)}%).` : `No HTTP 5xx responses were observed in the last ${state.minutes} minutes.`;
    if (query.includes('slow') || query.includes('latency')) return `${slow?.service || 'No route'} has the highest observed p95 latency at ${fmt(slow?.p95_latency_ms, 2)} ms.`;
    if (query.includes('tenant')) return state.tenants.length ? `${state.tenants[0].id} sent the most identified traffic: ${fmt(state.tenants[0].requests, 0)} real requests. Caller IDs come from X-Tenant-ID.` : 'No X-Tenant-ID headers were supplied, so tenant attribution is unavailable.';
    return `${fmt(state.summary.requests, 0)} real requests were observed across ${state.services.length} route labels in the last ${state.minutes} minutes. Mean response ${fmt(state.summary.avg_latency_ms, 2)} ms; p95 ${fmt(state.summary.p95_latency_ms, 2)} ms. Cost, energy and CPU are not inferred.`;
  }
  function renderAll() {
    renderRibbon(); renderChrome(); renderHeartbeat(); renderMetrics(); renderSignals(); renderTenantsAndWorkload(); renderAnalytics(); renderReport();
    $$('.suggestions button').forEach((button, index) => { button.textContent = ['Slowest route', '5xx errors'][index] || button.textContent; button.dataset.query = index ? 'Which routes have 5xx errors?' : 'What is the slowest route?'; });
    const answer = $('#command-answer');
    const submit = $('#command-submit');
    if (submit) submit.onclick = () => { const input = $('#command-input'); if (!input.value.trim()) return; answer.style.display = 'block'; answer.textContent = runQuery(input.value); };
    $('#command-input').onkeydown = event => { if (event.key === 'Enter') submit?.click(); };
    $$('.suggestions button').forEach(button => button.onclick = () => { $('#command-input').value = button.dataset.query; submit?.click(); });
    const count = $('.live-mode-count'); if (count) count.textContent = `${fmt(state.summary.requests, 0)} events`;
  }
  function wireNavigation() {
    $$('.nav-item,[data-goto]').forEach(button => button.addEventListener('click', () => setTimeout(() => {
      if ($('#page-analytics')?.classList.contains('active')) renderAnalytics();
      if ($('#page-reports')?.classList.contains('active')) renderReport();
      if ($('#page-waste')?.classList.contains('active')) renderSignals();
      if ($('#page-ecosystem')?.classList.contains('active')) drawMap();
    }, 20)));
    $('#analytics-range')?.addEventListener('click', event => {
      const button = event.target.closest('[data-range]'); if (!button) return;
      state.minutes = button.dataset.range === 'hour' ? 60 : 1440;
      refresh();
    });
    $('#severity-filter')?.addEventListener('change', renderSignals);
    $('#category-filter')?.addEventListener('change', renderSignals);
  }
  function wireMap() {
    const canvas = $('#ecosystem'); if (!canvas || canvas.dataset.liveWired) return;
    canvas.dataset.liveWired = 'true'; let drag = null;
    canvas.addEventListener('pointerdown', event => { drag = { x: event.clientX, y: event.clientY, startX: state.panX, startY: state.panY }; canvas.setPointerCapture(event.pointerId); });
    canvas.addEventListener('pointermove', event => {
      const rect = canvas.getBoundingClientRect(), x = event.clientX - rect.left, y = event.clientY - rect.top;
      const point = drag ? null : mapHit(x, y, rect.width, rect.height);
      const tooltip = $('#node-tooltip');
      if (drag && (Math.abs(event.clientX - drag.x) + Math.abs(event.clientY - drag.y) > 3)) { state.panX = drag.startX + event.clientX - drag.x; state.panY = drag.startY + event.clientY - drag.y; drawMap(); }
      if (point && tooltip) { tooltip.style.display = 'block'; tooltip.style.left = `${Math.min(rect.width - 170, x + 13)}px`; tooltip.style.top = `${Math.max(8, y + 10)}px`; tooltip.innerHTML = `<strong>${esc(point.service)}</strong><small>${point.kind === 'tenant' ? `${fmt(point.requests, 0)} requests · observed tenant ID` : `${fmt(point.requests, 0)} requests · p95 ${fmt(point.p95_latency_ms, 2)} ms · 5xx ${fmt(point.errors_5xx, 0)}`}</small>`; }
      else if (!drag && tooltip) tooltip.style.display = 'none';
    });
    canvas.addEventListener('pointerup', () => { drag = null; }); canvas.addEventListener('pointercancel', () => { drag = null; });
    canvas.addEventListener('wheel', event => { event.preventDefault(); state.zoom = Math.max(.72, Math.min(1.65, state.zoom * (event.deltaY < 0 ? 1.08 : .92))); drawMap(); }, { passive: false });
    $('#zoom-in').onclick = () => { state.zoom = Math.min(1.65, state.zoom * 1.12); drawMap(); };
    $('#zoom-out').onclick = () => { state.zoom = Math.max(.72, state.zoom / 1.12); drawMap(); };
    $('#zoom-reset').onclick = () => { state.zoom = 1; state.panX = 0; state.panY = 0; drawMap(); };
    window.addEventListener('resize', drawMap);
  }
  function mapHit(x, y, width, height) {
    const { nodes } = makeMapNodes(width, height); let closest = null, distance = 18;
    nodes.forEach(node => { const d = Math.hypot(node.x - x, node.y - y); if (d < distance) { distance = d; closest = node; } });
    return closest;
  }
  wireNavigation(); wireMap();
  refresh();
  window.setInterval(refresh, 15000);
})();
