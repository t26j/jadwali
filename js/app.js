/* جدولي – Jadwali : منطق الواجهة */
(function () {
  'use strict';
  const C = window.JadwaliCore;
  const $ = (id) => document.getElementById(id);

  /* ====================== الحالة ====================== */
  const state = {
    view: 'welcome', // welcome | planner
    method: 'manual', // manual | file
    fileView: 'upload', // upload | pickDept | courses | sections
    dept: '', // قسم الطالب
    browseDept: '',
    courseCode: '',
    query: '',
    sections: [], // شعب الملف المتاحة
    schedule: [], // جدول الطالب (كل المصادر)
    editingUid: null,
    seq: 1,
    meetRows: [],
    notice: '',
    pool: [], // شعب يدوية بديلة لتكوين الجداول
    basket: [], // مفاتيح المقررات المرشحة
    passed: [], // رموز مقررات الخطة التي علّم الطالب أنه اجتازها
    excluded: [], // شعب مستبعدة
    genSort: 'days',
    allowMismatch: false,
    genResult: null,
    genDept: null,
    searchMode: 'course', // course | doctor (في تصفح الملف)
    doctor: '',
    prefs: { noDays: [], minStart: '', maxEnd: '' },
  };
  let index = { courses: new Map(), depts: [] };

  const STORE = 'jadwali.session.v1';
  function save() {
    try {
      sessionStorage.setItem(STORE, JSON.stringify({ sections: state.sections, schedule: state.schedule, dept: state.dept, seq: state.seq, pool: state.pool, basket: state.basket, excluded: state.excluded, prefs: state.prefs, passed: state.passed }));
    } catch (e) { /* التخزين المؤقت اختياري */ }
  }
  function load() {
    try {
      const d = JSON.parse(sessionStorage.getItem(STORE) || 'null');
      if (!d) return false;
      state.sections = d.sections || [];
      state.schedule = d.schedule || [];
      state.dept = d.dept || '';
      state.seq = d.seq || 1;
      state.pool = d.pool || [];
      state.basket = d.basket || [];
      state.excluded = d.excluded || [];
      state.passed = d.passed || [];
      if (d.prefs) state.prefs = d.prefs;
      return true;
    } catch (e) { return false; }
  }

  /* ====================== أدوات ====================== */
  function el(tag, attrs, ...kids) {
    const n = document.createElement(tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (k.startsWith('aria-') && typeof v === 'boolean') { n.setAttribute(k, String(v)); continue; }
      if (v == null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else if (k === 'dataset') Object.assign(n.dataset, v);
      else n.setAttribute(k, v === true ? '' : v);
    }
    for (const k of kids.flat()) if (k != null && k !== false) n.append(k.nodeType ? k : document.createTextNode(k));
    return n;
  }
  const dayName = (d) => C.DAYS[d].name;
  const rangeText = (a, b) => C.fmtRange(a, b);

  let toastTimer;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.hidden = true), 2200);
  }

  async function copyText(text, okMsg) {
    try {
      await navigator.clipboard.writeText(text);
    } catch (e) {
      const ta = el('textarea', { style: 'position:fixed;opacity:0;top:0' });
      ta.value = text;
      document.body.append(ta);
      ta.select();
      try { document.execCommand('copy'); } catch (e2) { /* لا شيء */ }
      ta.remove();
    }
    toast(okMsg || 'تم النسخ');
  }

  function closeModal() { $('modalRoot').replaceChildren(); document.removeEventListener('keydown', escClose); }
  function escClose(e) { if (e.key === 'Escape') closeModal(); }
  function openModal(title, body, buttons, opts) {
    const btns = el('div', { class: 'btns' }, buttons.map((b) => el('button', { type: 'button', class: 'btn ' + (b.cls || 'btn-ghost'), onclick: () => { closeModal(); b.fn && b.fn(); } }, b.label)));
    const modal = el('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' }, el('h3', { text: title }), body, btns);
    if (opts && opts.wide) modal.classList.add('wide');
    const ov = el('div', { class: 'overlay', onclick: (e) => { if (e.target === ov) closeModal(); } }, modal);
    $('modalRoot').replaceChildren(ov);
    document.addEventListener('keydown', escClose);
    const first = btns.querySelector('button');
    if (first) first.focus();
  }

  function colorClass(code) {
    let h = 0;
    for (const ch of String(code || '?')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return 'c' + (1 + (h % 5));
  }

  const secLabel = (s) => (s.group ? 'شعبة ' + s.group : 'بدون رقم شعبة');

  /* ====================== التنقل ====================== */
  function show(view) {
    state.view = view;
    $('view-welcome').hidden = view !== 'welcome';
    $('view-planner').hidden = view !== 'planner';
    $('view-plan').hidden = view !== 'plan';
    $('topActions').hidden = view === 'welcome';
    document.querySelector('main').classList.toggle('wide', view === 'plan');
    window.scrollTo(0, 0);
  }

  function setMethod(m) {
    state.method = m;
    $('tabManual').setAttribute('aria-selected', m === 'manual');
    $('tabFile').setAttribute('aria-selected', m === 'file');
    $('paneManual').hidden = m !== 'manual';
    $('paneFile').hidden = m !== 'file';
    $('tabGen').setAttribute('aria-selected', m === 'gen');
    $('paneGen').hidden = m !== 'gen';
    $('genCard').hidden = m !== 'gen';
    $('tabPlans').setAttribute('aria-selected', m === 'plans');
    $('panePlans').hidden = m !== 'plans';
    if (m === 'file') renderFile();
    if (m === 'gen') { renderGen(); renderGenResults(); }
    if (m === 'plans') renderPlans();
  }

  function startFileMode() {
    show('planner');
    setMethod('file');
    if (!state.sections.length) state.fileView = 'upload';
    else if (!state.dept) state.fileView = 'pickDept';
    else if (state.fileView === 'upload') state.fileView = 'courses';
    renderFile();
  }

  /* ====================== فهرس الملف ====================== */
  function rebuildIndex() {
    index = C.buildIndex(state.sections);
  }

  /* ====================== إضافة / تعارض ====================== */
  function nextUid() { return 'm' + Date.now().toString(36) + (state.seq++); }

  function describeConflict(cf) {
    return cf.items.map((it) =>
      '«' + cf.other.name + '» (' + secLabel(cf.other) + ') — ' + dayName(it.day) + ' من ' + C.fmtTime(it.from) + ' إلى ' + C.fmtTime(it.to));
  }

  /**
   * يحاول إضافة شعبة (أو حفظ تعديل). يعرض نافذة واحدة فقط عند وجود تعارض/قيد/نفس المقرر.
   * opts: { editingUid, onBack }
   */
  function tryAdd(section, opts) {
    opts = opts || {};
    const others = state.schedule.filter((s) => s.uid !== opts.editingUid && s.uid !== section.uid);
    const conflicts = C.findConflicts(section, others);
    const same = !opts.editingUid && section.code ? others.filter((s) => s.code === section.code) : [];
    const warn = C.restrictionWarning(C.restrictionInfo(section, state.dept));
    const commit = (removeUids) => commitSection(section, opts.editingUid, removeUids || []);

    if (!conflicts.length && !same.length && !warn) return commit();

    const body = el('div');
    if (conflicts.length) {
      const items = conflicts.flatMap(describeConflict);
      body.append(el('div', { class: 'alert bad' }, el('b', { text: 'يوجد تعارض في الجدول' }),
        el('div', { text: '«' + section.name + '» (' + secLabel(section) + ') يتعارض مع:' }),
        el('ul', null, items.map((t) => el('li', { text: t })))));
    }
    if (!conflicts.length && same.length) {
      body.append(el('div', { class: 'alert warn' }, 'لديك في جدولك شعبة أخرى من المقرر نفسه: ' + same.map(secLabel).join('، ') + '.'));
    }
    if (warn) body.append(el('div', { class: 'alert warn', text: warn }));

    const back = () => { opts.onBack && opts.onBack(); };
    const removeSet = [...new Set([...conflicts.map((c) => c.other.uid), ...same.map((s) => s.uid)])];
    let title, buttons;
    if (conflicts.length) {
      title = 'لا يمكن إضافة الشعبة دون حل التعارض';
      buttons = [
        { label: conflicts.length > 1 || same.length ? 'حذف الشعب المتعارضة واستبدالها بالجديدة' : 'حذف الشعبة المتعارضة واستبدالها بالجديدة', cls: 'btn-primary', fn: () => commit(removeSet) },
        { label: 'الرجوع لاختيار شعبة أخرى', fn: back },
        { label: 'إلغاء إضافة الشعبة الجديدة' },
      ];
    } else if (same.length) {
      title = 'مقرر موجود في جدولك';
      buttons = [
        { label: 'استبدال الشعبة الحالية بالجديدة', cls: 'btn-primary', fn: () => commit(same.map((s) => s.uid)) },
        { label: 'إضافة الشعبة على أي حال', fn: () => commit() },
        { label: 'الرجوع لاختيار شعبة أخرى', fn: back },
      ];
    } else {
      title = 'تنبيه قبل الإضافة';
      buttons = [
        { label: 'إضافة الشعبة على أي حال', cls: 'btn-primary', fn: () => commit() },
        { label: 'الرجوع واختيار شعبة أخرى', fn: back },
      ];
    }
    openModal(title, body, buttons);
  }

  function commitSection(section, editingUid, removeUids) {
    const rm = new Set(removeUids);
    let list = state.schedule.filter((s) => !rm.has(s.uid));
    const item = Object.assign({}, section, { uid: section.uid || section.id });
    if (editingUid) {
      const i = list.findIndex((s) => s.uid === editingUid);
      if (i >= 0) list[i] = item; else list.push(item);
    } else list.push(item);
    state.schedule = list;
    save();
    toast(editingUid ? 'تم حفظ التعديل' : 'تمت إضافة «' + section.name + '» إلى جدولك');
    if (editingUid) cancelEdit();
    else if (section.source === 'manual') resetManualForm();
    renderAll();
  }

  function removeSection(uid) {
    state.schedule = state.schedule.filter((s) => s.uid !== uid);
    if (state.editingUid === uid) cancelEdit();
    save();
    renderAll();
  }

  /* ====================== الإدخال اليدوي ====================== */
  function newMeetRow(d) { return Object.assign({ days: [], start: '', end: '', building: '', room: '' }, d || {}); }

  function resetManualForm() {
    for (const id of ['fName', 'fCode', 'fHours', 'fGroup', 'fCrn', 'fDoctor', 'fDept']) $(id).value = '';
    state.meetRows = [newMeetRow()];
    state.editingUid = null;
    $('fAlt').checked = false;
    $('altRow').hidden = false;
    $('manualError').hidden = true;
    $('manualTitle').textContent = 'إضافة مادة';
    $('manualSubmit').textContent = 'إضافة المادة';
    $('manualCancel').hidden = true;
    renderMeetRows();
  }

  function cancelEdit() { resetManualForm(); }

  function renderMeetRows() {
    const root = $('meetRows');
    root.replaceChildren();
    state.meetRows.forEach((row, i) => {
      const days = el('div', { class: 'days' }, C.DAYS.map((d) =>
        el('button', {
          type: 'button', class: 'day-chip', 'aria-pressed': row.days.includes(d.id),
          onclick: (e) => {
            const on = row.days.includes(d.id);
            row.days = on ? row.days.filter((x) => x !== d.id) : [...row.days, d.id];
            e.currentTarget.setAttribute('aria-pressed', !on);
          },
        }, d.name)));
      const inp = (key, type, label, ph) => {
        const input = el('input', { type, value: row[key], placeholder: ph || '', 'aria-label': label, oninput: (e) => (row[key] = e.target.value) });
        return el('div', null, el('label', { text: label }), input);
      };
      const box = el('div', { class: 'mrow' }, days,
        el('div', { class: 'times' }, inp('start', 'time', 'وقت البداية'), inp('end', 'time', 'وقت النهاية')),
        el('div', { class: 'place' }, inp('building', 'text', 'المبنى (اختياري)'), inp('room', 'text', 'القاعة (اختياري)')),
        state.meetRows.length > 1 ? el('button', { type: 'button', class: 'btn btn-danger-ghost btn-sm rm', onclick: () => { state.meetRows.splice(i, 1); renderMeetRows(); } }, 'حذف هذا الموعد') : null);
      root.append(box);
    });
  }

  function formInput() {
    return {
      name: $('fName').value, code: $('fCode').value, hours: $('fHours').value, group: $('fGroup').value,
      crn: $('fCrn').value, instructor: $('fDoctor').value, dept: $('fDept').value,
      meetings: state.meetRows,
    };
  }

  function submitManual(e) {
    e.preventDefault();
    const uid = state.editingUid || nextUid();
    const res = C.buildManualSection(formInput(), uid);
    const err = $('manualError');
    if (res.error) { err.textContent = res.error; err.hidden = false; return; }
    err.hidden = true;
    if ($('fAlt').checked && !state.editingUid) return addAlternative(res.section);
    tryAdd(res.section, { editingUid: state.editingUid, onBack: () => $('fName').focus() });
  }

  function startEdit(uid) {
    const s = state.schedule.find((x) => x.uid === uid);
    if (!s) return;
    if (s.source !== 'manual') return changeSection(s);
    show('planner');
    setMethod('manual');
    state.editingUid = uid;
    $('altRow').hidden = true;
    $('fName').value = s.name || '';
    $('fCode').value = s.code || '';
    $('fHours').value = s.hours == null ? '' : s.hours;
    $('fGroup').value = s.group || '';
    $('fCrn').value = s.crn || '';
    $('fDoctor').value = (s.instructors || [])[0] || '';
    $('fDept').value = s.restrictionRaw || '';
    // تجميع المواعيد المتطابقة وقتًا وقاعةً في صف واحد
    const map = new Map();
    for (const m of s.meetings) {
      const k = [m.start, m.end, m.building || '', m.room || ''].join('|');
      if (!map.has(k)) map.set(k, newMeetRow({ days: [], start: C.fmtTime(m.start), end: C.fmtTime(m.end), building: m.building || '', room: m.room || '' }));
      map.get(k).days.push(m.day);
    }
    state.meetRows = [...map.values()];
    $('manualTitle').textContent = 'تعديل المادة';
    $('manualSubmit').textContent = 'حفظ التعديل';
    $('manualCancel').hidden = false;
    $('manualError').hidden = true;
    renderMeetRows();
    $('panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('fName').focus();
  }

  function changeSection(s) {
    if (!state.sections.length || !index.courses.has(s.code)) {
      toast('لا تتوفر شعب أخرى لهذا المقرر في الملفات المرفوعة');
      return;
    }
    show('planner');
    setMethod('file');
    state.fileView = 'sections';
    state.courseCode = s.code;
    renderFile();
    $('panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  /* ====================== رفع الملفات ====================== */
  function loadScript(src) {
    return new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = res;
      s.onerror = () => rej(new Error('تعذّر تحميل مكتبة قراءة PDF.'));
      document.head.append(s);
    });
  }
  let pdfReady = null;
  function ensurePdfLib() {
    if (!pdfReady) {
      pdfReady = (async () => {
        await loadScript('libs/pdf.classic.js');
        await loadScript('libs/pdf.worker.classic.js'); // يُشغَّل داخل الصفحة نفسها (يعمل حتى بفتح الملف مباشرة)
        try { window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'libs/pdf.worker.classic.js'; } catch (e) { /* لا شيء */ }
        return window.pdfjsLib;
      })().catch((e) => { pdfReady = null; throw e; });
    }
    return pdfReady;
  }

  function setStatus(msg, kind, progress) {
    const box = $('uploadStatus');
    if (!msg) { box.hidden = true; return; }
    box.hidden = false;
    box.className = 'status' + (kind === 'err' ? ' err' : '');
    box.replaceChildren(el('div', { text: msg }));
    if (progress != null) box.append(el('div', { class: 'bar' }, el('i', { style: 'width:' + Math.round(progress * 100) + '%' })));
  }

    // قراءة الملفات بتوافق أوسع مع Safari على iPhone.
    // بعض إصدارات Safari لا توفر Blob/File.arrayBuffer() بشكل موثوق.
    function readFileAsArrayBuffer(file) {
        if (file && typeof file.arrayBuffer === 'function') {
            return file.arrayBuffer();
        }
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(reader.error || new Error('تعذّرت قراءة الملف من الجهاز.'));
            reader.onabort = () => reject(new Error('تم إلغاء قراءة الملف.'));
            reader.readAsArrayBuffer(file);
        });
    }

  async function readPdf(file) {
    const pdfjs = await ensurePdfLib();
    const data = new Uint8Array(await readFileAsArrayBuffer(file));
    const doc = await pdfjs.getDocument({ data, useSystemFonts: true, verbosity: 0 }).promise;
    const pages = [];
    for (let p = 1; p <= doc.numPages; p++) {
      setStatus('جارٍ قراءة الملف… الصفحة ' + p + ' من ' + doc.numPages, 'info', p / doc.numPages);
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      pages.push({ items: tc.items.map((i) => ({ str: i.str, x: i.transform[4], y: i.transform[5], w: i.width })) });
      await new Promise((r) => setTimeout(r, 0));
    }
    return C.parsePdfPages(pages);
  }

  function htmlTableRows(text) {
    const doc = new DOMParser().parseFromString(text, 'text/html');
    const out = [];
    for (const tb of doc.querySelectorAll('table')) {
      const rows = [...tb.querySelectorAll('tr')].map((tr) => [...tr.children].map((td) => td.textContent));
      if (rows.length > out.length) { out.length = 0; out.push(...rows); }
    }
    return out;
  }

  async function readExcel(file) {
    const buf = new Uint8Array(await readFileAsArrayBuffer(file));
    const isZip = buf[0] === 0x50 && buf[1] === 0x4b;
    let sheets;
    if (isZip) {
      sheets = await window.JadwaliXlsx.readXlsx(buf);
    } else {
      const head = new TextDecoder('utf-8').decode(buf.subarray(0, 600)).trimStart().toLowerCase();
      if (head.startsWith('<')) sheets = [{ rows: htmlTableRows(new TextDecoder('utf-8').decode(buf)) }]; // ملفات XLS المصدَّرة بصيغة HTML
      else throw new Error('xls-binary');
    }
    const all = { records: [], warnings: [], stats: {} };
    for (const sh of sheets) {
      const r = C.parseSheetRows(sh.rows);
      if (r.records.length) { all.records.push(...r.records); all.warnings.push(...r.warnings); }
    }
    return all;
  }

  async function handleFile(file) {
    if (!file) return;
    const name = (file.name || '').toLowerCase();
    $('uploadStatus').hidden = true;
    try {
      setStatus('جارٍ قراءة الملف…', 'info', 0.02);
      let res;
      if (name.endsWith('.pdf') || file.type === 'application/pdf') res = await readPdf(file);
      else if (/\.(xlsx|xlsm|xls)$/.test(name)) res = await readExcel(file);
      else throw new Error('bad-type');

      if (!res.records.length) {
        throw new Error('لم أتمكن من التعرف على بيانات الجدول في هذا الملف. جرّب ملف Excel، أو استخدم الإدخال اليدوي.');
      }
      const secs = C.recordsToSections(res.records, 'file');
      secs.forEach((s) => (s.uid = s.id));
      if (!secs.length) throw new Error('لم يتم العثور على شعب في الملف.');
      const merged = C.mergeSections(state.sections, secs);
      state.sections = merged.sections;
      rebuildIndex();
      save();
      state.notice = [...new Set(res.warnings)].join(' ');
      state.fileView = state.dept ? 'courses' : 'pickDept';
      state.browseDept = state.dept || '';
      setStatus('');
      toast('تمت قراءة ' + secs.length + ' شعبة من ' + new Set(secs.map((s) => s.code)).size + ' مقررًا');
      renderFile();
    } catch (e) {
      let msg = e && e.message ? e.message : 'تعذّرت قراءة الملف.';
      if (msg === 'bad-type') msg = 'الصيغة غير مدعومة. ارفع ملف PDF أو Excel (XLSX).';
      else if (msg === 'xls-binary') msg = 'صيغة XLS القديمة غير مدعومة. افتح الملف في Excel واحفظه بصيغة XLSX (حفظ باسم)، أو ارفع ملف PDF.';
      else if (msg === 'not-zip' || msg === 'not-xlsx') msg = 'تعذّر فتح الملف. تأكد أنه ملف Excel بصيغة XLSX سليم.';
      else if (/Invalid PDF|PasswordException|MissingPDF/i.test(msg) || (e && /Invalid|Password|Missing/.test(e.name || ''))) msg = 'تعذّر فتح ملف PDF. تأكد أن الملف سليم وغير محمي بكلمة مرور.';
      setStatus(msg, 'err');
    }
  }

  /* ====================== عرض تصفح الملف ====================== */
  function renderFile() {
    const up = $('fileUpload');
    const br = $('fileBrowse');
    const v = state.fileView;
    const hasData = state.sections.length > 0;
    up.hidden = !(v === 'upload' || !hasData);
    br.hidden = up.hidden === false;
    $('uploadBack').hidden = !hasData;
    if (!up.hidden) return;
    br.replaceChildren();

    const nCourses = index.courses.size;
    br.append(el('div', { class: 'loaded' },
      el('span', { text: 'تم تحميل ' + state.sections.length + ' شعبة من ' + nCourses + ' مقررًا' }),
      el('span', { class: 'loaded-btns' },
        el('button', { type: 'button', class: 'btn btn-ghost', onclick: exportUniversity }, 'تصدير بتصميم جدولي'),
        el('button', { type: 'button', class: 'btn btn-ghost', onclick: () => { state.fileView = 'upload'; renderFile(); } }, 'رفع ملف آخر'))));
    if (state.notice) br.append(el('div', { class: 'note', text: state.notice, style: 'margin-bottom:8px' }));

    if (v === 'pickDept') return renderPickDept(br);
    if (v === 'sections') return renderSections(br);
    return renderCourses(br);
  }

  const ALL_DEPT = '*ALL*';
  function allDeptObj() {
    const seen = new Map();
    for (const d of index.depts) for (const c of d.courses) if (!seen.has(c.code)) seen.set(c.code, c);
    return { name: 'جميع الأقسام', courses: [...seen.values()].sort((x, y) => C.cmpNatural(x.code, y.code)) };
  }
  /** متطلبات المقرر من الخطط الدراسية (أسماء) — فارغة إن لم يوجد في أي خطة */
  let preMap = null, preMapFor = null;
  function prereqNamesFor(code) {
    if (preMapFor !== window.JADWALI_PLANS) {
      preMap = new Map(); preMapFor = window.JADWALI_PLANS;
      for (const prog of window.JADWALI_PLANS || []) {
        const nm = new Map(prog.courses.filter((c) => c.c).map((c) => [c.c, c.n]));
        for (const c of prog.courses) {
          if (!c.c || c.s || (!c.p.length && !c.x)) continue;
          const k = normCode(c.c);
          if (!preMap.has(k)) preMap.set(k, new Set());
          c.p.forEach((p) => preMap.get(k).add(nm.get(p) || p));
          if (c.x) preMap.get(k).add(c.x);
        }
      }
    }
    const s = preMap.get(normCode(code));
    return s ? [...s] : [];
  }

  function renderPickDept(br) {
    br.append(el('h2', { class: 'pane-title', text: 'اختر قسمك' }));
    br.append(el('div', { class: 'dept-list' }, index.depts.map((d) =>
      el('button', { type: 'button', class: 'dept-btn', onclick: () => { state.dept = d.name === C.NO_DEPT ? '' : d.name; state.browseDept = d.name; state.fileView = 'courses'; state.query = ''; save(); renderFile(); } },
        el('span', { text: d.name }), el('small', { text: d.courses.length + ' مقرر' })))));
    const allN = new Set(index.depts.flatMap((d) => d.courses.map((c) => c.code))).size;
    br.append(el('button', { type: 'button', class: 'dept-btn dept-all', onclick: () => { state.browseDept = ALL_DEPT; state.fileView = 'courses'; state.query = ''; save(); renderFile(); } }, el('span', { text: 'إظهار جميع الأقسام' }), el('small', { text: allN + ' مقرر' })));
    br.append(el('p', { class: 'hint', text: 'يمكنك لاحقًا الانتقال إلى أي قسم آخر لإضافة مقررات مشتركة، دون فقدان ما أضفته.' }));
  }

  /** الدكاترة من بيانات الملف: اسم ← شعبه (دون تخمين: الشعب بلا اسم محاضر لا تُدرج) */
  function doctorsMap() {
    const map = new Map();
    for (const sec of state.sections) for (const name of sec.instructors || []) {
      if (!name) continue;
      if (!map.has(name)) map.set(name, { name, key: C.searchKey(name), sections: [] });
      map.get(name).sections.push(sec);
    }
    return map;
  }

  function renderCourses(br) {
    if (state.browseDept !== ALL_DEPT && (!state.browseDept || !index.depts.some((d) => d.name === state.browseDept))) state.browseDept = state.dept && index.depts.some((d) => d.name === state.dept) ? state.dept : (index.depts[0] || {}).name;
    const dep = state.browseDept === ALL_DEPT ? allDeptObj() : index.depts.find((d) => d.name === state.browseDept);
    const modeBtn = (m, label) => el('button', { type: 'button', class: 'seg-btn', 'aria-selected': state.searchMode === m, onclick: () => { state.searchMode = m; state.query = ''; state.doctor = ''; renderFile(); } }, label);
    const mode = el('div', { class: 'seg', style: 'grid-template-columns:1fr 1fr;margin-bottom:8px' }, modeBtn('course', 'بحث بالمقرر'), modeBtn('doctor', 'بحث بالدكتور'));
    br.append(mode);
    if (state.searchMode === 'doctor') return renderDoctors(br);

    const sel = el('select', { id: 'deptSel', 'aria-label': 'القسم', onchange: (e) => { state.browseDept = e.target.value; state.query = ''; renderFile(); } },
      [el('option', { value: ALL_DEPT, selected: state.browseDept === ALL_DEPT }, 'جميع الأقسام (' + allDeptObj().courses.length + ')')].concat(index.depts.map((d) => el('option', { value: d.name, selected: d.name === state.browseDept }, d.name + ' (' + d.courses.length + ')'))));
    const search = el('input', { type: 'search', id: 'courseSearch', placeholder: 'ابحث باسم المقرر أو رمزه', value: state.query, 'aria-label': 'بحث', oninput: (e) => { state.query = e.target.value; fillCourseList(); } });
    br.append(el('div', { class: 'browse-bar' },
      el('div', null, el('label', { for: 'deptSel', text: 'القسم' }), sel),
      state.dept ? el('div', { class: 'mydept' }, 'قسمك: ' + state.dept + ' — ', el('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: () => { state.fileView = 'pickDept'; renderFile(); } }, 'تغيير')) : el('div', { class: 'mydept' }, el('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: () => { state.fileView = 'pickDept'; renderFile(); } }, 'تحديد قسمي')),
      search));
    const list = el('div', { class: 'course-list', id: 'courseList' });
    br.append(list);
    function fillCourseList() {
      const items = C.filterCourses(dep ? dep.courses : [], state.query);
      list.replaceChildren();
      if (!items.length) { list.append(el('p', { class: 'empty', text: 'لا توجد مقررات مطابقة.' })); return; }
      for (const c of items) {
        const added = state.schedule.filter((s) => s.code === c.code).length;
        list.append(el('button', { type: 'button', class: 'course', onclick: () => { state.courseCode = c.code; state.fileView = 'sections'; renderFile(); $('panel').scrollTo && $('panel').scrollTo(0, 0); } },
          el('span', { class: 'c-name', text: c.name || c.code }),
          (() => { const pn = prereqNamesFor(c.code); return pn.length ? el('span', { class: 'c-pre', text: '(المتطلب: ' + pn.join('، ') + ')' }) : null; })(),
          el('span', { class: 'c-meta' },
            el('span', { class: 'c-code', text: c.code }),
            el('span', { text: (c.hours != null ? c.hours + ' ساعات' : 'الساعات غير متوفرة') }),
            el('span', { text: c.sections.length + (c.sections.length === 1 ? ' شعبة' : ' شعب') }),
            added ? el('span', { class: 'badge', text: 'في جدولك' }) : null)));
      }
    }
    fillCourseList();
  }

  function renderDoctors(br) {
    const docs = doctorsMap();
    if (state.doctor && docs.has(state.doctor)) {
      const d = docs.get(state.doctor);
      br.append(el('button', { type: 'button', class: 'btn btn-ghost btn-sm back', onclick: () => { state.doctor = ''; renderFile(); } }, '→ العودة إلى الدكاترة'));
      const byCourse = new Map();
      for (const sec of d.sections) { if (!byCourse.has(sec.code)) byCourse.set(sec.code, []); byCourse.get(sec.code).push(sec); }
      br.append(el('div', { class: 'sec-head' }, el('h3', { text: d.name }), el('div', { class: 'c-meta', text: d.sections.length + ' شعبة في ' + byCourse.size + ' مقرر' })));
      const wrap = el('div', { class: 'sec-list' });
      for (const [code, secs] of [...byCourse.entries()].sort((a, b) => C.cmpNatural(a[0], b[0]))) {
        wrap.append(el('div', { class: 'doc-course', text: (secs[0].name || code) + ' · ' + code }));
        secs.sort((a, b) => C.cmpNatural(a.group, b.group)).forEach((sec) => wrap.append(sectionCard(sec)));
      }
      br.append(wrap);
      return;
    }
    const input = el('input', { type: 'search', id: 'docSearch', placeholder: 'ابحث باسم الدكتور', value: state.query, 'aria-label': 'بحث بالدكتور', oninput: (e) => { state.query = e.target.value; fill(); } });
    br.append(el('div', { class: 'browse-bar' }, input));
    const list = el('div', { class: 'course-list', id: 'docList' });
    br.append(list);
    function fill() {
      const terms = C.searchKey(state.query).split(' ').filter(Boolean);
      const items = [...docs.values()].filter((d) => terms.every((t) => d.key.includes(t))).sort((a, b) => a.name.localeCompare(b.name, 'ar'));
      list.replaceChildren();
      if (!docs.size) { list.append(el('p', { class: 'empty', text: 'لا تتوفر أسماء المحاضرين في الملف المرفوع.' })); return; }
      if (!items.length) { list.append(el('p', { class: 'empty', text: 'لا يوجد دكتور بهذا الاسم.' })); return; }
      for (const d of items.slice(0, 60)) {
        const nCourses = new Set(d.sections.map((x) => x.code)).size;
        list.append(el('button', { type: 'button', class: 'course', onclick: () => { state.doctor = d.name; renderFile(); } },
          el('span', { class: 'c-name', text: d.name }),
          el('span', { class: 'c-meta' }, el('span', { text: d.sections.length + ' شعبة' }), el('span', { text: nCourses + ' مقرر' }))));
      }
      if (items.length > 60) list.append(el('p', { class: 'hint', text: 'يوجد ' + (items.length - 60) + ' آخرون، اكتب اسمًا أدق.' }));
    }
    fill();
  }

  function sectionCard(s, course) {
    const inSched = state.schedule.some((x) => x.uid === s.uid);
    const rinfo = C.restrictionInfo(s, state.dept);
    const gm = C.groupMeetings(s);
    const card = el('article', { class: 'sec' + (inSched ? ' added' : '') });
    card.append(el('div', { class: 'sec-top' },
      el('span', { class: 'sec-no', text: secLabel(s) }),
      s.crn ? el('span', { class: 'crn' }, 'CRN ' + s.crn, el('button', { type: 'button', 'aria-label': 'نسخ CRN', onclick: () => copyText(s.crn, 'تم نسخ CRN ' + s.crn) }, 'نسخ')) : null));
    card.append(el('ul', { class: 'mt' }, gm.map((g) =>
      el('li', null, el('span', { class: 'd', text: dayName(g.day) }), el('span', { class: 't', text: rangeText(g.start, g.end) }),
        (g.buildings.length || g.rooms.length) ? el('span', { class: 'p', text: [g.buildings.join('، '), g.rooms.join('، ')].filter(Boolean).join(' · ') }) : null))));
    const kv = [];
    if (s.instructors.length) kv.push('المحاضر: ' + s.instructors.join('، '));
    if (s.hours != null) kv.push('الساعات: ' + s.hours);
    if (s.capacity != null) kv.push('السعة: ' + s.capacity + (s.enrolled != null ? ' · المسجلون: ' + s.enrolled : ''));
    if (kv.length) card.append(el('div', { class: 'kv' }, kv.map((t) => el('span', { text: t }))));
    if (s.restrictionRaw) {
      card.append(el('div', { class: 'restr' }, el('span', { text: 'قيود القسم: ' + s.restrictionRaw }),
        rinfo.status === 'mismatch' ? el('span', { class: 'badge warn', text: 'قد لا تناسب قسمك' }) : rinfo.status === 'match' ? el('span', { class: 'badge', text: 'مناسبة لقسمك' }) : null));
    }
    if (inSched) card.append(el('button', { type: 'button', class: 'btn btn-danger-ghost', onclick: () => { removeSection(s.uid); renderFile(); } }, 'مضافة ✓ — إزالة من جدولي'));
    else card.append(el('button', { type: 'button', class: 'btn btn-primary', onclick: () => tryAdd(s, { onBack: () => { if (state.searchMode !== 'doctor') state.fileView = 'sections'; renderFile(); } }) }, 'إضافة إلى جدولي'));
    return card;
  }

  function renderSections(br) {
    const c = index.courses.get(state.courseCode);
    if (!c) { state.fileView = 'courses'; return renderFile(); }
    br.append(el('button', { type: 'button', class: 'btn btn-ghost btn-sm back', onclick: () => { state.fileView = 'courses'; renderFile(); } }, '→ العودة إلى المقررات'));
    br.append(el('div', { class: 'sec-head' }, el('h3', { text: c.name }),
      el('div', { class: 'c-meta' }, el('span', { class: 'c-code', text: c.code }), ' · ' + (c.hours != null ? c.hours + ' ساعات' : '') + ' · ' + c.sections.length + ' شعبة')));
    br.append(el('div', { class: 'sec-list' }, c.sections.map((s) => sectionCard(s, c))));
  }



  /* ====================== الخطط الدراسية ====================== */
  const planUI = { prog: null, view: 'L1', open: null, mode: 'chart' };
  let planMapFor = null;
  let planMap = new Map();
  const normCode = (c) => String(c || '').replace(/[\s-]/g, '').toUpperCase();
  const TYPE_NAME = { u: 'متطلب جامعة', c: 'متطلب كلية', p: 'متطلب برنامج' };

  function fileCourseByPlanCode(code) {
    if (planMapFor !== index) {
      planMap = new Map();
      for (const c of index.courses.values()) planMap.set(normCode(c.code), c);
      planMapFor = index;
    }
    return planMap.get(normCode(code)) || null;
  }

  function planViews(prog) {
    const views = [];
    const lv = [...new Set(prog.courses.filter((c) => c.g == null).map((c) => c.l))].sort((a, b) => a - b);
    for (const l of lv) views.push({ key: 'L' + l, label: 'المستوى ' + l, el: false, l, test: (c) => c.g == null && c.l === l });
    const eg = [];
    for (const c of prog.courses) if (c.g != null && !eg.some((e) => e.l === c.l && e.g === c.g)) eg.push({ l: c.l, g: c.g });
    eg.sort((a, b) => a.l - b.l || a.g - b.g);
    for (const e of eg) views.push({ key: 'E' + e.l + '-' + e.g, label: 'اختياري ' + e.g + ' (م' + e.l + ')', el: true, l: e.l, test: (c) => c.g === e.g && c.l === e.l });
    return views;
  }

  /** القسم → مفتاح الخطة (لأجل التنبيهات). يتجاهل أقسام «تقنية». */
  function deptToPlanKey(name) {
    const n = C.searchKey(name || '');
    if (!n || n.includes('تقني')) return null;
    if (n.includes('حاسب')) return 'CENG';
    if (n.includes('كهرب')) return 'EENG';
    if (n.includes('مدني')) return 'CIVE';
    if (n.includes('ميكانيك')) return 'MENG';
    if (n.includes('عمار')) return 'ARCH';
    return null;
  }
  const activePlan = () => {
    const PL = window.JADWALI_PLANS || [];
    const key = planUI.prog || deptToPlanKey(state.dept);
    return PL.find((p) => p.key === key) || null;
  };

  /** تنبيهات المتطلبات السابقة لشعبة معينة بحسب الخطة المختارة. لا تفترض أن الطالب اجتاز شيئًا إلا ما علّمه. */
  function prereqWarnings(section) {
    const prog = activePlan();
    if (!prog || !section.code) return [];
    const code = normCode(section.code);
    const pc = prog.courses.find((c) => c.c && normCode(c.c) === code && !c.s);
    if (!pc) return [];
    const byCode = new Map(prog.courses.filter((c) => c.c).map((c) => [c.c, c]));
    const out = [];
    for (const p of pc.p) {
      if (state.passed.includes(p)) continue;
      const t = byCode.get(p);
      out.push({ code: p, prog: prog.key, text: 'تنبيه: يتطلب هذا المقرر اجتياز مقرر (' + (t ? t.n : p) + ') مسبقًا. تأكد من استيفاء المتطلب قبل التسجيل.' });
    }
    if (pc.x) out.push({ code: null, prog: prog.key, text: 'تنبيه: يشترط لهذا المقرر ' + pc.x + '.' });
    return out;
  }

  function gotoPlanCourse(progKey, code) {
    planUI.prog = progKey; planUI.open = code;
    const prog = (window.JADWALI_PLANS || []).find((p) => p.key === progKey);
    const c = prog && prog.courses.find((x) => x.c === code);
    if (c) { const v = planViews(prog).find((x) => x.test(c)); if (v) planUI.view = v.key; }
    show('plan'); setMethod('plans'); renderPlans();
  }

  function togglePassed(code) {
    const i = state.passed.indexOf(code);
    if (i >= 0) state.passed.splice(i, 1); else state.passed.push(code);
    save(); renderPlans();
  }

  function addLevelToBasket(prog, level) {
    let n = 0;
    for (const c of prog.courses) {
      if (c.g != null || c.s || !c.c || c.l !== level || state.passed.includes(c.c)) continue;
      const fc = fileCourseByPlanCode(c.c);
      if (!fc) continue;
      const key = 'c:' + fc.code;
      if (!state.basket.includes(key)) { state.basket.push(key); n++; }
    }
    state.genResult = null; save(); renderGen(); renderGenResults();
    toast(n ? 'أُضيف ' + n + ' مقرر من المستوى ' + level + ' إلى تكوين الجداول' : 'لا توجد مقررات مطروحة جديدة في هذا المستوى');
    renderPlans();
  }

  function renderPlans() {
    const root = $('panePlans');
    const card = $('planCard');
    const oldSc = document.querySelector('.fc-scroll');
    const keepScroll = oldSc ? { l: oldSc.scrollLeft, t: oldSc.scrollTop, y: window.scrollY } : null;
    root.replaceChildren();
    root.append(el('h2', { class: 'pane-title', text: 'الخطط الدراسية' }));
    const PL = window.JADWALI_PLANS;
    if (!PL || !PL.length) { root.append(el('p', { class: 'note', text: 'تعذّر تحميل بيانات الخطط.' })); return; }
    root.append(el('p', { class: 'hint', style: 'margin-top:0', text: 'اختر تخصصك فيُفتح مخطط الخطة في صفحة كاملة، وتضغط أي مقرر لترى متطلباته وشعبه.' }));
    root.append(el('div', { class: 'plan-progs' }, PL.map((p) =>
      el('button', { type: 'button', class: 'plan-prog', 'aria-pressed': planUI.prog === p.key, onclick: () => { planUI.prog = p.key; planUI.view = 'L1'; planUI.open = null; show('plan'); renderPlans(); } },
        p.name, el('small', { text: 'خطة ' + p.year }), el('small', { class: 'pc-code', text: p.plan })))));
    const prog = PL.find((p) => p.key === planUI.prog);
    $('scheduleCard').hidden = false;
    if (!prog) {
      if (state.view === 'plan') show('planner');
      root.append(el('p', { class: 'plan-disc', text: 'الموقع أداة مساعدة للتخطيط وليس بديلًا عن نظام التسجيل الرسمي للجامعة.' }));
      return;
    }
    if (!state.sections.length) {
      root.append(el('div', { class: 'note', style: 'margin:8px 0' }, 'لمعرفة المقررات المطروحة وشعبها، ارفع ملف الجدول الجامعي من تبويب «من ملف الجامعة». ',
        el('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: () => { startFileMode(); renderAll(); } }, 'رفع الملف')));
    }
    if (prog.noPrereq) root.append(el('div', { class: 'note', style: 'margin:8px 0', text: 'هذه الخطة لا تتضمن بيانات المتطلبات السابقة، فتظهر المقررات بدونها.' }));

    // أدوات المستوى
    const views = planViews(prog);
    const levels = views.filter((v) => !v.el).map((v) => v.l);
    const sel = el('select', { 'aria-label': 'المستوى' }, levels.map((l) => el('option', { value: String(l), text: 'المستوى ' + l })));
    root.append(el('div', { class: 'plan-tools' }, el('strong', { text: 'اختيار مقررات مستواك' }),
      el('div', { class: 'plan-tools-row' }, sel,
        el('button', { type: 'button', class: 'btn btn-primary btn-sm', onclick: () => addLevelToBasket(prog, Number(sel.value)) }, 'أضف المطروح إلى تكوين الجداول')),
      el('p', { class: 'hint', style: 'margin:6px 0 0', text: 'يضيف مقررات هذا المستوى المطروحة (عدا ما علّمته «اجتزته») لتكوين الجداول.' })));

    // ملاحظة المتطلبات
    root.append(el('div', { class: 'note', style: 'margin:8px 0', text: 'الموقع لا يعرف حالتك الأكاديمية. علّم المقررات التي اجتزتها في تفاصيل المقرر لتختفي تنبيهات متطلباتها.' }));

    // تفاصيل المقرر المحدد
    const byCode = new Map(prog.courses.filter((c) => c.c).map((c) => [c.c, c]));
    const dbox = $('planDetailBox'); dbox.replaceChildren();
    if (planUI.mode === 'chart' && planUI.open && byCode.get(planUI.open)) {
      dbox.append(el('button', { type: 'button', class: 'pd-x', 'aria-label': 'إغلاق التفاصيل', onclick: () => { planUI.open = null; renderPlans(); } }, '✕'), planDetail(prog, byCode.get(planUI.open), byCode));
      dbox.hidden = false;
    } else dbox.hidden = true;
    root.append(el('p', { class: 'plan-disc', text: 'الموقع أداة مساعدة للتخطيط وليس بديلًا عن نظام التسجيل الرسمي. تحقق من خطتك والمتطلبات مع القسم قبل التسجيل.' }));

    renderPlanCard(prog, views, byCode, keepScroll);
  }

  function renderPlanCard(prog, views, byCode, keepScroll) {
    $('planTitle').textContent = 'مخطط ' + prog.name + ' · خطة ' + prog.year;
    const chips = $('planChips'); chips.replaceChildren();
    chips.append(el('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: () => { planUI.mode = planUI.mode === 'chart' ? 'list' : 'chart'; renderPlans(); } }, planUI.mode === 'chart' ? 'عرض كقائمة' : 'عرض كمخطط'));
    const body = $('planBody'); body.replaceChildren();
    if (planUI.mode === 'list') { renderPlanList(body, prog, views, byCode); return; }

    const legend = el('div', { class: 'fc-legend' },
      el('span', { class: 'lg t-u' }, 'متطلب جامعة'), el('span', { class: 'lg t-c' }, 'متطلب كلية'), el('span', { class: 'lg t-p' }, 'متطلب برنامج'),
      el('span', { class: 'lg slot' }, 'خانة اختيارية'),
      state.sections.length ? el('span', { class: 'lg offd' }, 'باهت = غير مطروح هذا الفصل') : null,
      el('span', { class: 'lg arrow' }, 'اضغط على أي مقرر لإظهار الأسهم: برتقالي = متطلباته السابقة · وردي = ما يفتحه بعده'));
    body.append(legend);

    const L = layoutPlan(prog, views, byCode);
    const fc = el('div', { class: 'fc2', style: 'width:' + L.width + 'px;height:' + L.height + 'px' });
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('class', 'fc-svg'); svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('width', L.width); svg.setAttribute('height', L.height);
    svg.setAttribute('viewBox', '0 0 ' + L.width + ' ' + L.height);
    // شرائط المستويات
    for (const r of L.rows) {
      fc.append(el('div', { class: 'fc-band' + (r.el ? ' el' : '') + (r.idx % 2 ? ' alt' : ''), style: 'top:' + r.top + 'px;height:' + r.h + 'px' }));
      fc.append(el('div', { class: 'fc-lab' + (r.el ? ' el' : ''), style: 'top:' + r.top + 'px;height:' + r.h + 'px;left:' + L.labelLeft + 'px;width:' + L.labelW + 'px' },
        el('b', { text: r.label }), el('small', { text: r.hours + ' ساعة' })));
    }
    fc.append(svg);
    const open = planUI.open;
    const openC = open ? byCode.get(open) : null;
    const draw = (kind) => L.arrows.filter((ar) => ar.kind === kind);
    const ns = 'http://www.w3.org/2000/svg';
    const defs = document.createElementNS(ns, 'defs');
    const mk = (id, color) => {
      const m = document.createElementNS(ns, 'marker');
      m.setAttribute('id', id); m.setAttribute('viewBox', '0 0 10 10'); m.setAttribute('refX', '5'); m.setAttribute('refY', '9');
      m.setAttribute('markerWidth', '6'); m.setAttribute('markerHeight', '6'); m.setAttribute('orient', 'auto');
      const p = document.createElementNS(ns, 'path'); p.setAttribute('d', 'M0,0 L5,10 L10,0 z'); p.setAttribute('fill', color); m.append(p); defs.append(m);
    };
    const PALETTE = ['#c0392b', '#2563c4', '#1f9d6a', '#8e44ad', '#b9770e', '#0e8a9c', '#d35400', '#6c7a89'];
    const colorOf = (code) => { let h = 0; for (const ch of code) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return PALETTE[h % PALETTE.length]; };
    PALETTE.forEach((c, k) => mk('ah' + k, c)); mk('ahin', '#d97706'); mk('ahout', '#e11d48');
    svg.append(defs);
    const paths = [];
    for (const ar of L.arrows) {
      let kind = 'base', color = colorOf(ar.s), op = open ? 0.08 : 0.75, w = 1.4, mid = 'ah' + PALETTE.indexOf(color);
      if (open) {
        if (ar.t === open) { kind = 'in'; color = '#d97706'; op = 1; w = 2.6; mid = 'ahin'; }
        else if (ar.s === open) { kind = 'out'; color = '#e11d48'; op = 1; w = 2.6; mid = 'ahout'; }
      }
      const path = document.createElementNS(ns, 'path');
      path.setAttribute('d', ar.d); path.setAttribute('fill', 'none'); path.setAttribute('stroke', color);
      path.setAttribute('stroke-width', w); path.setAttribute('opacity', op); path.setAttribute('stroke-linecap', 'round');
      path.setAttribute('marker-end', 'url(#' + mid + ')');
      paths.push({ kind, path });
    }
    paths.filter((p) => p.kind !== 'base').forEach((p) => svg.append(p.path));
    for (const b of L.blocks) {
      const c = b.c;
      const fcnt = c.c && !c.s ? fileCourseByPlanCode(c.c) : null;
      const cls = ['fb', c.s ? 'slot' : (c.t ? 't-' + c.t : '')];
      if (!c.s && state.sections.length && !fcnt) cls.push('offd');
      if (c.c && state.passed.includes(c.c)) cls.push('passed');
      if (open && c.c) {
        if (c.c === open) cls.push('sel');
        else if (openC && openC.p.includes(c.c)) cls.push('pre');
        else if (c.p.includes(open)) cls.push('dep');
      }
      const meta = c.s ? (c.h != null ? c.h + ' س' : '') : [c.c, c.h != null ? c.h + ' س' : '', fcnt ? fcnt.sections.length + ' شعبة' : ''].filter(Boolean).join(' · ');
      fc.append(el('button', { type: 'button', class: cls.filter(Boolean).join(' '), title: c.s ? 'مقرر اختياري' : c.n + ' (' + c.c + ')', 'data-code': c.c || '',
        style: 'left:' + b.x + 'px;top:' + b.y + 'px;width:' + L.W + 'px;height:' + L.H + 'px', 'aria-pressed': !!(open && c.c === open),
        onclick: () => { if (c.s || !c.c) return; planUI.open = planUI.open === c.c ? null : c.c; renderPlans(); } },
        c.t && !c.s ? el('span', { class: 'fb-tag', text: { u: 'جامعة', c: 'كلية', p: 'برنامج' }[c.t] }) : null,
        el('span', { class: 'fb-n', text: c.s ? 'مقرر اختياري' : c.n }),
        el('span', { class: 'fb-c', text: meta })));
    }
    const scroll = el('div', { class: 'fc-scroll' }, fc);
    body.append(scroll);
    const avail = (body.clientWidth || window.innerWidth) - 4;
    if (avail > 0 && L.width > avail) fc.style.zoom = String(Math.max(0.5, avail / L.width).toFixed(3));
    requestAnimationFrame(() => { if (keepScroll) { scroll.scrollLeft = keepScroll.l; scroll.scrollTop = keepScroll.t; window.scrollTo(0, keepScroll.y); } });
  }

  /** يحسب مواضع البلكات والأسهم المتعامدة (بدون قياس DOM). المستويات صفوف، والمتطلب السابق دائمًا في صف أعلى. */
  function layoutPlan(prog, views, byCode) {
    const W = 128, H = 60, G = 26, PITCH = W + G, ROWPAD = 7, LABW = 78;
    // ترتيب الصفوف: المستوى ثم اختياريّاته
    const rows = [];
    for (const v of views.filter((x) => !x.el)) {
      rows.push({ label: v.label, el: false, l: v.l, cs: prog.courses.filter(v.test) });
      for (const e of views.filter((x) => x.el && x.l === v.l)) rows.push({ label: e.label, el: true, l: v.l, cs: prog.courses.filter(e.test) });
    }
    for (const e of views.filter((x) => x.el && !views.some((m) => !m.el && m.l === x.l))) rows.push({ label: e.label, el: true, l: e.l, cs: prog.courses.filter(e.test) });
    const pos = new Map();
    // توزيع الأعمدة: قرب متوسط أعمدة المتطلبات
    let maxCols = 0;
    rows.forEach((r, ri) => {
      r.idx = ri;
      const items = r.cs.map((c, i) => {
        const ps = c.p.map((p) => pos.get(p)).filter(Boolean);
        return { c, i, want: ps.length ? ps.reduce((t, q) => t + q.col, 0) / ps.length : i };
      });
      items.sort((a, b) => a.want - b.want || a.i - b.i);
      let prev = -1;
      for (const it of items) { it.col = prev + 1; prev = it.col; if (it.c.c) pos.set(it.c.c, { row: ri, col: it.col }); }
      r.items = items; maxCols = Math.max(maxCols, prev + 1);
    });
    // ضغط الأعمدة الفارغة
    const usedCols = [...new Set(rows.flatMap((r) => r.items.map((it) => it.col)))].sort((x, y) => x - y);
    const remap = new Map(usedCols.map((c, i) => [c, i]));
    for (const r of rows) for (const it of r.items) { it.col = remap.get(it.col); if (it.c.c) pos.set(it.c.c, { row: r.idx, col: it.col }); }
    maxCols = usedCols.length;
    const ncols = Math.max(maxCols, 1);
    const xOf = (col) => (ncols - 1 - col) * PITCH;
    // الأسهم
    const arrows = [];
    for (const c of prog.courses) {
      if (!c.c || c.s) continue;
      for (const p of c.p) {
        const s = pos.get(p), t = pos.get(c.c);
        if (s && t && s.row < t.row) arrows.push({ s: p, t: c.c, sr: s.row, sc: s.col, tr: t.row, tc: t.col });
      }
    }
    // مسارات القنوات: عدّ المسارات في كل فجوة بين صفين
    const gapLanes = new Array(rows.length).fill(0);
    for (const ar of arrows) {
      ar.g1 = ar.sr; ar.g2 = ar.tr - 1;
      ar.lane1 = gapLanes[ar.g1]++;
      ar.lane2 = ar.g2 === ar.g1 ? ar.lane1 : gapLanes[ar.g2]++;
    }
    const gapH = gapLanes.map((n) => Math.max(30, 16 + n * 5));
    const rowTop = []; const rowH = ROWPAD * 2 + H;
    let y = 0;
    rows.forEach((r, ri) => { r.top = y; r.h = rowH; rowTop[ri] = y; y += rowH + (ri < rows.length - 1 ? gapH[ri] : 0); });
    const height = y;
    // نقاط الخروج والدخول
    const outs = new Map(), ins = new Map();
    for (const ar of arrows) { (outs.get(ar.s) || outs.set(ar.s, []).get(ar.s)).push(ar); (ins.get(ar.t) || ins.set(ar.t, []).get(ar.t)).push(ar); }
    for (const list of outs.values()) { list.sort((a, b) => a.tc - b.tc); list.forEach((ar, k) => { ar.xo = (k - (list.length - 1) / 2) * 12; }); }
    for (const list of ins.values()) { list.sort((a, b) => a.sc - b.sc); list.forEach((ar, k) => { ar.xi = (k - (list.length - 1) / 2) * 12; }); }
    const gutterCount = new Map();
    const rnd = (pts, rad) => {
      let d = 'M' + pts[0][0] + ',' + pts[0][1];
      for (let k = 1; k < pts.length - 1; k++) {
        const [x0, y0] = pts[k - 1], [x1, y1] = pts[k], [x2, y2] = pts[k + 1];
        const l1 = Math.hypot(x1 - x0, y1 - y0), l2 = Math.hypot(x2 - x1, y2 - y1);
        const r = Math.min(rad, l1 / 2, l2 / 2);
        if (r < 1) { d += ' L' + x1 + ',' + y1; continue; }
        const ax = x1 - (x1 - x0) / l1 * r, ay = y1 - (y1 - y0) / l1 * r;
        const bx = x1 + (x2 - x1) / l2 * r, by = y1 + (y2 - y1) / l2 * r;
        d += ' L' + ax + ',' + ay + ' Q' + x1 + ',' + y1 + ' ' + bx + ',' + by;
      }
      const last = pts[pts.length - 1]; d += ' L' + last[0] + ',' + last[1];
      return d;
    };
    for (const ar of arrows) {
      const xs = xOf(ar.sc) + W / 2 + ar.xo, ys = rowTop[ar.sr] + ROWPAD + H;
      const xt = xOf(ar.tc) + W / 2 + ar.xi, yt = rowTop[ar.tr] + ROWPAD;
      const y1 = rowTop[ar.g1] + rowH + 8 + ar.lane1 * 5;
      const y2 = rowTop[ar.g2] + rowH + 8 + ar.lane2 * 5;
      let pts;
      if (ar.g1 === ar.g2) pts = [[xs, ys], [xs, y1], [xt, y1], [xt, yt]];
      else {
        const toRight = xs > xt; // المصدر على يمين الهدف
        const gx0 = toRight ? xOf(ar.tc) + W + G / 2 : xOf(ar.tc) - G / 2;
        const key = (toRight ? 'r' : 'l') + ar.tc;
        const n = gutterCount.get(key) || 0; gutterCount.set(key, n + 1);
        const gx = gx0 + (((n % 5) - 2) * 4);
        pts = [[xs, ys], [xs, y1], [gx, y1], [gx, y2], [xt, y2], [xt, yt]];
      }
      // إزالة النقاط المكررة
      pts = pts.filter((p, k) => k === 0 || p[0] !== pts[k - 1][0] || p[1] !== pts[k - 1][1]);
      ar.d = rnd(pts, 7);
    }
    const blocks = [];
    for (const r of rows) for (const it of r.items) blocks.push({ c: it.c, x: xOf(it.col), y: rowTop[r.idx] + ROWPAD });
    for (const r of rows) r.hours = r.cs.reduce((t, c) => t + (c.h || 0), 0);
    return { rows, blocks, arrows, W, H, width: ncols * PITCH + LABW, height, labelLeft: ncols * PITCH, labelW: LABW - 6 };
  }

  function planDetail(prog, c, byCode) {
    const box = el('div', { class: 'pd' });
    box.append(el('div', { class: 'pc-top' }, el('span', { class: 'pc-name', text: c.n }), el('span', { class: 'pc-code', text: c.c })));
    const meta = [c.h != null ? c.h + ' ساعات معتمدة' : '', c.t ? TYPE_NAME[c.t] : '', c.e].filter(Boolean).join(' · ');
    box.append(el('div', { class: 'pc-meta', text: meta }));
    const fcnt = fileCourseByPlanCode(c.c);
    box.append(el('div', { class: 'pc-meta' },
      !state.sections.length ? el('span', { class: 'badge off', text: 'ارفع الملف لمعرفة المطروح' })
        : fcnt ? el('span', { class: 'badge', text: 'مطروح · ' + fcnt.sections.length + ' شعبة' }) : el('span', { class: 'badge off', text: 'غير مطروح هذا الفصل' })));
    const jump = (t) => el('button', { type: 'button', onclick: () => { planUI.open = t.c; const v = planViews(prog).find((x) => x.test(t)); if (v) planUI.view = v.key; renderPlans(); } }, t.n + ' ', el('span', { class: 'pc-code', text: t.c }));
    if (c.p.length || c.x) {
      const pre = el('div', { class: 'pc-pre' }, el('strong', { text: 'المتطلب السابق: ' }));
      c.p.forEach((code, i) => { const t = byCode.get(code); if (i) pre.append('، '); pre.append(t ? jump(t) : code); });
      if (c.x) pre.append((c.p.length ? ' + ' : '') + c.x);
      box.append(pre);
    }
    const deps = prog.courses.filter((x) => x.c && x.p.includes(c.c));
    if (deps.length) {
      const d = el('div', { class: 'pc-pre' }, el('strong', { text: 'يفتح بعده: ' }));
      deps.forEach((t, i) => { if (i) d.append('، '); d.append(jump(t)); });
      box.append(d);
    }
    const passed = state.passed.includes(c.c);
    box.append(el('label', { class: 'chk' }, el('input', { type: 'checkbox', checked: passed, onchange: () => togglePassed(c.c) }), el('span', { text: ' اجتزت هذا المقرر' })));
    if (fcnt) {
      const key = 'c:' + fcnt.code; const inB = state.basket.includes(key);
      box.append(el('div', { class: 'pc-act' },
        el('button', { type: 'button', class: 'btn btn-ghost btn-sm', disabled: inB, onclick: () => { addToBasket(key); toast('أُضيف «' + fcnt.name + '» إلى تكوين الجداول'); renderPlans(); } }, inB ? 'في تكوين الجداول ✓' : 'أضف إلى تكوين الجداول')));
      box.append(el('div', { class: 'pc-secs' }, fcnt.sections.map((s) => sectionCard(s, fcnt))));
    }
    return box;
  }

  function renderPlanList(body, prog, views, byCode) {
    if (!views.some((v) => v.key === planUI.view)) planUI.view = views[0].key;
    body.append(el('div', { class: 'plan-levels', role: 'group', 'aria-label': 'المستويات' }, views.map((v) =>
      el('button', { type: 'button', class: 'plan-lv' + (v.el ? ' el' : ''), 'aria-pressed': planUI.view === v.key, onclick: () => { planUI.view = v.key; planUI.open = null; renderPlans(); } }, v.label))));
    const view = views.find((v) => v.key === planUI.view);
    const list = prog.courses.filter(view.test);
    const hrs = list.reduce((t, c) => t + (c.h || 0), 0);
    body.append(el('div', { class: 'plan-sum', text: list.length + ' مقررات · ' + hrs + ' ساعة معتمدة' + (view.el ? ' (يُختار منها بحسب الخطة)' : '') }));
    for (const c of list) body.append(planCourseRow(prog, c, byCode));
  }

  function planCourseRow(prog, c, byCode) {
    const fc = c.c && !c.s ? fileCourseByPlanCode(c.c) : null;
    const isOpen = planUI.open === (c.c || '') && c.c;
    const row = el('article', { class: 'pc' + (isOpen ? ' open' : '') });
    row.append(el('div', { class: 'pc-top' },
      el('span', { class: 'pc-name', text: c.s ? 'مقرر اختياري' : c.n }),
      c.c && !c.s ? el('span', { class: 'pc-code', text: c.c }) : null));
    const meta = [];
    if (c.h != null) meta.push(c.h + ' ساعات');
    if (c.e && !c.s) meta.push(c.e);
    row.append(el('div', { class: 'pc-meta' }, meta.join(' · '), ' ',
      c.m ? el('span', { class: 'badge warn', text: 'في آخر ترم (نُقل من المستوى ' + c.m + ' حسب التحديث الأخير)' }) : null, ' ',
      c.s ? el('span', { class: 'badge off', text: 'يُختار من قائمة الاختياري' })
        : !state.sections.length ? el('span', { class: 'badge off', text: 'ارفع الملف لمعرفة المطروح' })
        : fc ? el('span', { class: 'badge', text: 'مطروح · ' + fc.sections.length + ' شعبة' }) : el('span', { class: 'badge off', text: 'غير مطروح هذا الفصل' })));
    if (c.p.length || c.x) {
      const pre = el('div', { class: 'pc-pre' }, el('strong', { text: 'المتطلب السابق: ' }));
      c.p.forEach((code, i) => {
        const t = byCode.get(code);
        if (i) pre.append('، ');
        pre.append(el('button', { type: 'button', onclick: () => {
          if (t) { const v = planViews(prog).find((x) => x.test(t)); if (v) { planUI.view = v.key; planUI.open = t.c; renderPlans(); } }
        } }, (t ? t.n : '') + ' ', el('span', { class: 'pc-code', text: code })));
      });
      if (c.x) pre.append((c.p.length ? ' + ' : '') + c.x);
      row.append(pre);
    }
    if (fc) {
      const key = 'c:' + fc.code;
      const inBasket = state.basket.includes(key);
      row.append(el('div', { class: 'pc-act' },
        el('button', { type: 'button', class: 'btn btn-ghost btn-sm', 'aria-expanded': !!isOpen, onclick: () => { planUI.open = isOpen ? null : c.c; renderPlans(); } }, isOpen ? 'إخفاء الشعب' : 'عرض الشعب'),
        el('button', { type: 'button', class: 'btn btn-ghost btn-sm', disabled: inBasket, onclick: () => { addToBasket(key); toast('أُضيف «' + fc.name + '» إلى تكوين الجداول'); renderPlans(); } }, inBasket ? 'في تكوين الجداول ✓' : 'أضف إلى تكوين الجداول')));
      if (isOpen) row.append(el('div', { class: 'pc-secs' }, fc.sections.map((s) => sectionCard(s, fc))));
    }
    return row;
  }

  /* ====================== تكوين الجداول ====================== */
  const groupKey = (s) => 'c:' + (s.code || C.searchKey(s.name));

  function groupSections(key) {
    const out = [];
    const code = key.slice(2);
    const fileCourse = index.courses.get(code.toUpperCase());
    if (fileCourse) out.push(...fileCourse.sections);
    out.push(...state.pool.filter((s) => groupKey(s) === key));
    return out;
  }

  function groupInfo(key) {
    const secs = groupSections(key);
    if (!secs.length) return null;
    const best = secs.reduce((a, b) => ((b.name || '').length > (a.name || '').length ? b : a), secs[0]);
    return { key, name: best.name || best.code, code: best.code, hours: best.hours, sections: secs };
  }

  function allGroupsForSearch() {
    const map = new Map();
    for (const c of index.courses.values()) map.set('c:' + c.code, { key: 'c:' + c.code, name: c.name, code: c.code, n: c.sections.length });
    for (const s of state.pool) {
      const k = groupKey(s);
      if (!map.has(k)) map.set(k, { key: k, name: s.name, code: s.code, n: 0 });
      map.get(k).n++;
    }
    return [...map.values()];
  }

  function addToBasket(key) {
    if (!state.basket.includes(key)) state.basket.push(key);
    state.genResult = null;
    save();
    renderGen();
    renderGenResults();
  }

  function removeFromBasket(key) {
    state.basket = state.basket.filter((k) => k !== key);
    state.pool = state.pool.filter((s) => groupKey(s) !== key);
    state.genResult = null;
    save();
    renderGen();
    renderGenResults();
  }

  function addAlternative(section) {
    state.pool.push(Object.assign({}, section, { alt: true }));
    const k = groupKey(section);
    if (!state.basket.includes(k)) state.basket.push(k);
    state.genResult = null;
    save();
    resetManualForm();
    toast('أُضيفت «' + section.name + '» (' + secLabel(section) + ') كخيار في تكوين الجداول');
    setMethod('gen');
  }

  function renderGen() {
    const root = $('paneGen');
    const hadFocus = document.activeElement && document.activeElement.id === 'genSearch';
    const prevQ = $('genSearch') ? $('genSearch').value : '';
    root.replaceChildren();
    root.append(el('h2', { class: 'pane-title', text: 'تكوين جداول' }));
    root.append(el('p', { class: 'hint', style: 'margin-top:0', text: 'أضف المقررات التي تريد تسجيلها، وسيكوّن الموقع كل الجداول الممكنة الخالية من التعارض لتختار منها.' }));

    // الخطوة 1: القسم — الخطوة 2: المقررات
    const hasData = state.sections.length > 0 || state.pool.length > 0;
    if (!hasData) {
      root.append(el('div', { class: 'note', text: 'لاختيار المقررات حسب القسم، ارفع ملف الجامعة أولًا. ويمكنك أيضًا إضافة شعب يدوية كخيارات من تبويب «إدخال يدوي».' }));
      root.append(el('button', { type: 'button', class: 'btn btn-ghost btn-sm', style: 'margin-top:8px', onclick: () => { state.fileView = 'upload'; setMethod('file'); } }, 'رفع ملف الجامعة'));
    } else {
      const depts = index.depts;
      if (state.genDept == null || (state.genDept !== '__all' && !depts.some((d) => d.name === state.genDept))) {
        state.genDept = state.dept && depts.some((d) => d.name === state.dept) ? state.dept : '__all';
      }
      const sel = el('select', { id: 'genDept', 'aria-label': 'القسم', onchange: (e) => { state.genDept = e.target.value; renderGen(); } },
        el('option', { value: '__all' }, 'كل الأقسام'),
        depts.map((d) => el('option', { value: d.name }, d.name + ' (' + d.courses.length + ')')));
      sel.value = state.genDept;
      const input = el('input', { type: 'search', id: 'genSearch', placeholder: 'ابحث بالاسم أو الرمز', value: prevQ, 'aria-label': 'بحث عن مقرر', oninput: () => fillHits() });
      const res = el('div', { class: 'gen-search-res scroll' });
      const candidates = () => {
        if (state.genDept === '__all') return allGroupsForSearch();
        const d = depts.find((x) => x.name === state.genDept);
        return (d ? d.courses : []).map((c) => ({ key: 'c:' + c.code, name: c.name, code: c.code, n: c.sections.length }));
      };
      const fillHits = () => {
        res.replaceChildren();
        const terms = C.searchKey(input.value).split(' ').filter(Boolean);
        const all = candidates().filter((g) => terms.every((t) => (C.searchKey(g.name) + ' ' + C.searchKey(g.code)).includes(t)));
        const hits = all.filter((g) => !state.basket.includes(g.key));
        if (!hits.length) { res.append(el('p', { class: 'hint', text: all.length ? 'كل المقررات المطابقة مضافة إلى قائمتك.' : 'لا توجد مقررات مطابقة.' })); return; }
        for (const g of hits.slice(0, 40)) res.append(el('div', { class: 'gen-hit' },
          el('span', { class: 'nm' }, g.name, el('br'), el('small', { text: g.code + (g.n ? ' · ' + g.n + ' شعبة' : '') })),
          el('button', { type: 'button', class: 'btn btn-primary btn-sm', onclick: () => addToBasket(g.key) }, 'إضافة')));
        if (hits.length > 40) res.append(el('p', { class: 'hint', text: 'يوجد ' + (hits.length - 40) + ' مقرر آخر، استخدم البحث لتضييق القائمة.' }));
      };
      root.append(el('div', { class: 'field' }, el('label', { for: 'genDept', text: '١. اختر القسم' }), sel),
        el('div', { class: 'field' }, el('label', { for: 'genSearch', text: '٢. اختر المقررات (يمكنك تغيير القسم وإضافة مقررات من أقسام أخرى)' }), input, res));
      fillHits();
      if (hadFocus) input.focus();
    }

    // السلة
    const keys = state.basket.filter((k) => groupInfo(k));
    root.append(el('h3', { class: 'pane-title', style: 'font-size:.98rem', text: 'مقرراتي المرشحة (' + keys.length + ')' }));
    const list = el('div', { class: 'gen-basket' });
    if (!keys.length) list.append(el('p', { class: 'hint', text: 'لم تضف مقررات بعد. ابحث أعلاه، أو أضف شعبًا يدويًا من تبويب «إدخال يدوي» مع تفعيل «كخيار بديل».' }));
    for (const k of keys) {
      const g = groupInfo(k);
      const usable = g.sections.filter((s) => !state.excluded.includes(s.uid)).length;
      const det = el('details', null, el('summary', { text: 'اختيار الشعب (' + usable + ' من ' + g.sections.length + ')' }),
        g.sections.map((s) => {
          const gm = C.groupMeetings(s).map((m) => C.DAYS[m.day].name + ' ' + rangeText(m.start, m.end)).join('، ');
          const cb = el('input', { type: 'checkbox', checked: !state.excluded.includes(s.uid), onchange: (e) => {
            state.excluded = e.target.checked ? state.excluded.filter((u) => u !== s.uid) : [...state.excluded, s.uid];
            state.genResult = null; save(); renderGen(); renderGenResults();
          } });
          return el('label', { class: 'opt-sec' }, cb, el('span', { text: secLabel(s) + (s.instructors[0] ? ' · ' + s.instructors[0] : '') + ' — ' + gm }));
        }));
      det.open = state._openKey === k;
      det.addEventListener('toggle', () => { if (det.open) state._openKey = k; else if (state._openKey === k) state._openKey = null; });
      list.append(el('div', { class: 'bk' },
        el('div', { class: 'bk-top' }, el('span', { class: 'nm' }, g.name, el('small', { text: g.code + (g.hours != null ? ' · ' + g.hours + ' ساعات' : '') })),
          el('button', { type: 'button', class: 'btn btn-danger-ghost btn-sm', onclick: () => removeFromBasket(k) }, 'إزالة')), det));
    }
    root.append(list);

    // تفضيلات الأيام والأوقات
    const pf = state.prefs;
    const prefBox = el('details', { class: 'prefs' }, el('summary', { text: 'تفضيلات الأيام والأوقات' + ((pf.noDays.length || pf.minStart || pf.maxEnd) ? ' (مفعّلة)' : '') }));
    prefBox.open = !!(pf.noDays.length || pf.minStart || pf.maxEnd);
    prefBox.append(el('p', { class: 'hint', text: 'أيام لا تريد محاضرات فيها:' }));
    prefBox.append(el('div', { class: 'days' }, C.DAYS.map((d) => el('button', {
      type: 'button', class: 'day-chip', 'aria-pressed': pf.noDays.includes(d.id),
      onclick: (e) => { const on = pf.noDays.includes(d.id); pf.noDays = on ? pf.noDays.filter((x) => x !== d.id) : [...pf.noDays, d.id]; e.currentTarget.setAttribute('aria-pressed', !on); state.genResult = null; save(); renderGenResults(); },
    }, d.name))));
    const tin = (key, label) => el('div', null, el('label', { class: 'tl', text: label }),
      el('input', { type: 'time', value: pf[key], 'aria-label': label, onchange: (e) => { pf[key] = e.target.value; state.genResult = null; save(); renderGenResults(); } }));
    prefBox.append(el('div', { class: 'row2' }, tin('minStart', 'لا محاضرات قبل'), tin('maxEnd', 'لا محاضرات بعد')));
    root.append(prefBox);

    // خيارات
    root.append(el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: state.allowMismatch, onchange: (e) => { state.allowMismatch = e.target.checked; state.genResult = null; renderGenResults(); } }),
      el('span', { text: 'تضمين الشعب المخصصة لقسم آخر (قد لا تكون متاحة لك في التسجيل)' })));
    if (state.schedule.length) root.append(el('p', { class: 'hint', text: 'المواد الموجودة حاليًا في جدولك وغير المضافة هنا تبقى ثابتة، وسيُراعى ألا تتعارض معها الجداول المقترحة.' }));
    root.append(el('button', { type: 'button', class: 'btn btn-primary', style: 'width:100%', disabled: !keys.length, onclick: runGenerate }, 'تكوين الجداول'));
  }

  function runGenerate() {
    const keys = state.basket.filter((k) => groupInfo(k));
    if (!keys.length) return toast('أضف مقررًا واحدًا على الأقل');
    const groups = keys.map(groupInfo);
    const fixed = state.schedule.filter((s) => !keys.includes(groupKey(s)));
    const res = C.generateSchedules(groups, fixed, { limit: 40, sort: state.genSort, studentDept: state.dept, allowMismatch: state.allowMismatch, excluded: new Set(state.excluded),
      prefs: { noDays: state.prefs.noDays, minStart: C.parseSingleTime(state.prefs.minStart), maxEnd: C.parseSingleTime(state.prefs.maxEnd) } });
    state.genResult = { res, keys, fixedCount: fixed.length };
    renderGenResults();
    $('genCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function renderGenResults() {
    const root = $('genResults');
    const chips = $('genChips');
    root.replaceChildren();
    chips.replaceChildren();
    const gr = state.genResult;
    if (!gr) {
      root.append(el('p', { class: 'empty', text: 'اختر مقرراتك من اللوحة الجانبية ثم اضغط «تكوين الجداول».' }));
      return;
    }
    const { res } = gr;
    const nameOf = (g) => '«' + (g.name || g.code) + '»';
    if (!res.results.length) {
      const r = res.reason || {};
      let msg = 'لا توجد جداول خالية من التعارض بهذه المقررات.';
      if (r.type === 'none') msg = 'لا توجد شعب متاحة للمقرر ' + nameOf(r.group) + ' بعد الاستبعاد.' + (state.dept && !state.allowMismatch ? ' جرّب تفعيل «تضمين الشعب المخصصة لقسم آخر».' : '');
      else if (r.type === 'prefs') msg = 'كل شعب المقرر ' + nameOf(r.group) + ' تخالف تفضيلاتك للأيام أو الأوقات. خفّف التفضيلات أو اختر مقررًا آخر.';
      else if (r.type === 'fixed') msg = 'كل شعب المقرر ' + nameOf(r.group) + ' تتعارض مع مواد جدولك الحالية.';
      else if (r.type === 'pair') msg = 'المقرران ' + nameOf(r.a) + ' و' + nameOf(r.b) + ' تتعارض كل شعبهما مع بعضها، فلا يمكن الجمع بينهما.';
      else msg += ' كل مقرر يناسب غيره بشكل منفرد، لكن لا يوجد ترتيب يجمعها كلها. جرّب إزالة أحد المقررات أو إتاحة شعب أكثر.';
      root.append(el('div', { class: 'alert bad' }, el('b', { text: 'لا توجد جداول ممكنة' }), el('div', { text: msg })));
      return;
    }
    chips.append(el('span', { class: 'chip ok', text: res.total + (res.truncated ? '+' : '') + ' جدول ممكن' }));
    const sortSel = el('select', { 'aria-label': 'ترتيب الجداول', onchange: (e) => { state.genSort = e.target.value; runGenerate(); } },
      [['days', 'الأقل أيامًا في الدوام'], ['gaps', 'الأقل فراغات بين المحاضرات'], ['late', 'أتأخر بداية للمحاضرات'], ['early', 'أبكر نهاية للدوام']].map(([v, t]) => el('option', { value: v, selected: v === state.genSort }, 'ترتيب: ' + t)));
    root.append(el('div', { class: 'field' }, sortSel));
    if (res.total > res.results.length) root.append(el('p', { class: 'hint', text: 'عرض أفضل ' + res.results.length + ' جدولًا من أصل ' + res.total + (res.truncated ? ' أو أكثر' : '') + ' بحسب الترتيب المختار. قلّل المقررات أو استبعد شعبًا لتضييق الخيارات.' }));
    const grid = el('div', { class: 'gen-grid' });
    res.results.forEach((r, i) => {
      const all = r.sections.concat(state.schedule.filter((s) => !gr.keys.includes(groupKey(s))));
      const rng = C.timeRange(all, 8, 15);
      const gapH = Math.round((r.m.gaps / 60) * 10) / 10;
      const card = el('div', { class: 'opt-card' },
        el('h3', { text: 'الخيار ' + (i + 1) }),
        el('div', { class: 'chips' },
          el('span', { class: 'chip', text: r.m.days + ' أيام دوام' }),
          el('span', { class: 'chip', text: 'فراغات ' + gapH + ' س' }),
          el('span', { class: 'chip', text: C.fmtTime(r.m.earliest) + ' ← ' + C.fmtTime(r.m.latest) })),
        el('div', { class: 'wk-scroll' }, buildWeekGrid(all, { hp: 30, mini: true, rng })),
        el('ul', { class: 'opt-lines' }, r.sections.map((s) => el('li', null,
          el('div', { class: 'ol-top' }, el('b', { text: s.name }), el('span', { text: secLabel(s) }), s.crn ? el('span', { class: 'c', text: 'CRN ' + s.crn }) : null),
          meetingsSummary(s).map((t) => el('div', { class: 'ol-m', text: t }))))),
        el('div', { class: 'opt-btns' },
          el('button', { type: 'button', class: 'btn btn-ghost', onclick: () => openModal('الخيار ' + (i + 1), el('div', { class: 'wk-scroll' }, buildWeekGrid(all, { hp: 56, rng })), [{ label: 'اختيار هذا الجدول', cls: 'btn-primary', fn: () => applyOption(r, gr.keys) }, { label: 'إغلاق' }], { wide: true }) }, 'معاينة كاملة'),
          el('button', { type: 'button', class: 'btn btn-primary', onclick: () => applyOption(r, gr.keys) }, 'اختيار هذا الجدول')));
      grid.append(card);
    });
    root.append(grid);
  }

  function applyOption(r, keys) {
    const kept = state.schedule.filter((s) => !keys.includes(groupKey(s)));
    const added = r.sections.map((s) => Object.assign({}, s, { uid: s.uid || s.id }));
    state.schedule = kept.concat(added);
    save();
    renderAll();
    toast('تم اعتماد الجدول، وهو الآن في «جدولي الأسبوعي»');
    $('scheduleCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  /* ====================== الجدول الأسبوعي ====================== */
  const HP = 56;
  /** يبني الجدول الأسبوعي. o: { hp, mini, interactive, rng } */
  function buildWeekGrid(secs, o) {
    o = o || {};
    const hp = o.hp || HP;
    const rng = o.rng || C.timeRange(secs, 8, 16);
    const hours = (rng.end - rng.start) / 60;
    const conflicting = new Set();
    for (const cf of C.scheduleConflicts(secs)) { conflicting.add(cf.a.uid); conflicting.add(cf.b.uid); }

    const grid = el('div', { class: 'wk' + (o.mini ? ' mini-wk' : ''), style: '--hp:' + hp + 'px' });
    grid.append(el('div', { class: 'h', text: o.mini ? '' : 'الوقت' }));
    C.DAYS.forEach((d) => grid.append(el('div', { class: 'h', text: d.name })));
    const times = el('div', { class: 'times', style: 'height:' + hours * hp + 'px' });
    for (let h = 0; h <= hours; h++) times.append(el('span', { style: 'top:' + h * hp + 'px', text: C.fmtTime(rng.start + h * 60) }));
    grid.append(times);
    C.DAYS.forEach((d) => {
      const col = el('div', { class: 'col', style: 'height:' + hours * hp + 'px' });
      for (const s of secs) {
        for (const g of C.groupMeetings(s)) {
          if (g.day !== d.id) continue;
          const top = ((g.start - rng.start) / 60) * hp;
          const h = Math.max(((g.end - g.start) / 60) * hp - 2, o.mini ? 20 : 26);
          const long = h >= (o.mini ? 34 : 44);
          const label = o.mini ? (s.code || s.name) : s.name;
          const attrs = {
            type: 'button', class: 'block ' + colorClass(s.code || s.name) + (conflicting.has(s.uid) ? ' conf' : ''),
            style: 'top:' + top + 'px;height:' + h + 'px', title: s.name + ' – ' + secLabel(s) + ' – ' + rangeText(g.start, g.end),
          };
          if (o.interactive) attrs.onclick = () => showDetails(s); else attrs.tabindex = '-1';
          const place = [g.buildings.join('، '), g.rooms.join('، ')].filter(Boolean).join(' · ');
          col.append(el('button', attrs, el('b', { text: label }), long && !o.mini ? el('span', { text: secLabel(s) }) : null,
            (long || !o.mini) ? el('span', { class: 'bt', text: rangeText(g.start, g.end) }) : null,
            place && !o.mini && h >= 56 ? el('span', { class: 'bp', text: place }) : null));
        }
      }
      grid.append(col);
    });
    return grid;
  }

  function renderGrid() {
    const secs = state.schedule;
    $('emptyNote').hidden = secs.length > 0;
    $('weekGrid').replaceChildren(buildWeekGrid(secs, { interactive: true }));
  }

  /** أسطر نصية لمواعيد الشعبة: «الأحد، الثلاثاء 08:00 – 09:40 · مبنى 4 قاعة 12» */
  function meetingsSummary(s) {
    const map = new Map();
    for (const g of C.groupMeetings(s)) {
      const k = g.start + '-' + g.end + '|' + g.buildings.join(',') + '|' + g.rooms.join(',');
      if (!map.has(k)) map.set(k, { g, days: [] });
      map.get(k).days.push(dayName(g.day));
    }
    return [...map.values()].map(({ g, days }) => {
      const place = [g.buildings.join('، '), g.rooms.join('، ')].filter(Boolean).join(' ');
      return days.join('، ') + '  ' + rangeText(g.start, g.end) + (place ? ' · ' + place : '');
    });
  }

  function showDetails(s) {
    const gm = C.groupMeetings(s);
    const dl = el('dl');
    const add = (k, v) => { if (v) dl.append(el('dt', { text: k }), el('dd', { text: v })); };
    add('رمز المقرر', s.code);
    add('الشعبة', s.group);
    add('CRN', s.crn);
    add('الساعات', s.hours != null ? String(s.hours) : '');
    add('المحاضر', s.instructors.join('، '));
    add('القسم المرتبط', s.restrictionRaw);
    gm.forEach((g) => add(dayName(g.day), rangeText(g.start, g.end) + ([g.buildings.join('، '), g.rooms.join('، ')].filter(Boolean).length ? ' · ' + [g.buildings.join('، '), g.rooms.join('، ')].filter(Boolean).join(' ') : '')));
    openModal(s.name, dl, [
      { label: s.source === 'manual' ? 'تعديل' : 'تغيير الشعبة', cls: 'btn-primary', fn: () => startEdit(s.uid) },
      { label: 'حذف من الجدول', cls: 'btn-danger-ghost', fn: () => { removeSection(s.uid); if (state.method === 'file') renderFile(); } },
      { label: 'إغلاق' },
    ]);
  }

  /* ====================== الملخص ====================== */
  function renderSummary() {
    const secs = state.schedule;
    const conf = C.scheduleConflicts(secs);
    const hrs = C.totalHours(secs);

    const mk = (txt, cls) => el('span', { class: 'chip' + (cls ? ' ' + cls : ''), text: txt });
    const chips = [mk(secs.length + ' مواد'), mk(hrs + ' ساعة معتمدة'), conf.length ? mk('تعارضات: ' + conf.length, 'bad') : mk(secs.length ? 'لا توجد تعارضات' : 'لا توجد تعارضات', 'ok')];
    $('sumChips').replaceChildren(...chips);
    $('statChips').replaceChildren(...chips.map((c) => c.cloneNode(true)));

    const banner = $('conflictBanner');
    if (conf.length) {
      banner.hidden = false;
      banner.replaceChildren(el('div', { class: 'alert bad' }, el('b', { text: 'يوجد تعارض في الجدول' }),
        el('ul', null, conf.flatMap((c) => c.items.map((it) => el('li', { text: '«' + c.a.name + '» مع «' + c.b.name + '» — ' + dayName(it.day) + ' من ' + C.fmtTime(it.from) + ' إلى ' + C.fmtTime(it.to) }))))));
    } else banner.hidden = true;

    const body = $('summaryBody');
    if (!secs.length) { body.replaceChildren(el('p', { class: 'sum-empty', text: 'سيظهر ملخص جدولك هنا بعد إضافة المواد.' })); return; }
    const sorted = secs.slice().sort((a, b) => ((a.meetings[0] || {}).day - (b.meetings[0] || {}).day) || ((a.meetings[0] || {}).start - (b.meetings[0] || {}).start));
    const rows = sorted.map((s) => el('tr', null,
      el('td', null, el('b', { text: s.name })),
      el('td', { class: 'num', text: s.code || '—' }),
      el('td', { class: 'num', text: s.hours != null ? String(s.hours) : '—' }),
      el('td', { class: 'num', text: s.group || '—' }),
      el('td', null, s.crn ? el('button', { type: 'button', class: 'copy-crn', title: 'نسخ CRN', onclick: () => copyText(s.crn, 'تم نسخ CRN ' + s.crn) }, s.crn) : '—'),
      el('td', { class: 'tm' }, C.groupMeetings(s).map((g) => el('div', null, dayName(g.day) + ' ', el('span', { class: 't', text: rangeText(g.start, g.end) })))),
      el('td', { text: s.restrictionRaw || '—' })));
    const table = el('table', { class: 'sum' },
      el('thead', null, el('tr', null, ['المقرر', 'الرمز', 'الساعات', 'الشعبة', 'CRN', 'الأيام والأوقات', 'القسم المرتبط'].map((h) => el('th', { text: h })))),
      el('tbody', null, rows),
      el('tfoot', null, el('tr', null, el('td', { text: 'إجمالي المواد: ' + secs.length, colspan: 2 }), el('td', { class: 'num', text: String(hrs) }), el('td', { colspan: 2, text: 'مجموع الساعات المعتمدة' }), el('td', { colspan: 2, text: conf.length ? 'حالة التعارضات: يوجد ' + conf.length + ' تعارض' : 'حالة التعارضات: لا يوجد تعارض ✓' }))));
    body.replaceChildren(el('div', { class: 'print-title', text: 'جدولي – Jadwali' }), el('div', { class: 'tbl-wrap' }, table));
  }

  function renderAll() {
    renderGrid();
    renderSummary();
    if (state.method === 'file' && !$('paneFile').hidden && state.fileView !== 'upload') renderFile();
    if (state.method === 'plans') renderPlans();
  }


  /* ====================== تصدير جدول الجامعة بتصميم جدولي ====================== */
  function timesOf(sec) {
    const map = new Map();
    for (const g of C.groupMeetings(sec)) {
      const k = g.start + '-' + g.end;
      if (!map.has(k)) map.set(k, { g, days: [] });
      map.get(k).days.push(dayName(g.day));
    }
    return [...map.values()].map(({ g, days }) => days.join('، ') + '  ' + rangeText(g.start, g.end));
  }
  function placesOf(sec) {
    const out = [];
    for (const m of sec.meetings) {
      const t = [m.building, m.room].filter(Boolean).join(' ');
      if (t && !out.includes(t)) out.push(t);
    }
    return out;
  }

  function buildUniPrint(deptName) {
    const root = $('uniPrint');
    root.replaceChildren();
    const courses = deptName === '__all'
      ? [...index.courses.values()].sort((a, b) => C.cmpNatural(a.code, b.code))
      : ((index.depts.find((d) => d.name === deptName) || { courses: [] }).courses);
    const college = (state.sections.find((x) => x.college) || {}).college || 'جدول المقررات';
    const logo = el('img', { class: 'print-logo', alt: '', src: window.JADWALI_LOGO || 'assets/logo.png', onerror: (e) => e.target.remove() });
    const nSecs = courses.reduce((a, c) => a + c.sections.length, 0);
    root.append(el('div', { class: 'up-head' }, logo,
      el('div', { class: 'up-title' }, el('div', { class: 'up-t1', text: college }),
        el('div', { class: 'up-t2', text: (deptName === '__all' ? 'جميع الأقسام' : deptName) + ' · ' + courses.length + ' مقرر · ' + nSecs + ' شعبة' })),
      el('div', { class: 'up-brand', text: 'جدولي – Jadwali' })));
    for (const c of courses) {
      const rows = c.sections.map((sec) => {
        const sub = [sec.restrictionRaw].filter(Boolean).join(' ؛ ');
        return el('tr', null,
          el('td', { class: 'n', text: sec.group || '—' }),
          el('td', { class: 'n', text: sec.crn || '—' }),
          el('td', { text: sec.instructors.join('، ') || '—' }),
          el('td', { class: 'tm' }, timesOf(sec).map((t) => el('div', { text: t }))),
          el('td', { text: placesOf(sec).join(' / ') || '—' }),
          el('td', { class: 'n', text: sec.capacity != null ? sec.capacity + (sec.enrolled != null ? ' / ' + sec.enrolled : '') : '—' }),
          el('td', { class: 'rs', text: sub || '—' }));
      });
      root.append(el('div', { class: 'up-course' },
        el('div', { class: 'up-ch' }, el('b', { text: c.name || c.code }), el('span', { class: 'c', text: c.code }), el('span', { text: (c.hours != null ? c.hours + ' ساعات' : '') + ' · ' + c.sections.length + ' شعبة' })),
        el('table', { class: 'up-t' },
          el('thead', null, el('tr', null, ['الشعبة', 'CRN', 'المحاضر', 'الأيام والأوقات', 'المبنى والقاعة', 'السعة / المسجلون', 'قيود القسم'].map((h) => el('th', { text: h })))),
          el('tbody', null, rows))));
    }
    root.append(el('p', { class: 'up-foot', text: 'سبحان الله وبحمده، سبحان الله العظيم · أستغفر الله وأتوب إليه · اللهم صلِّ وسلِّم على نبينا محمد' }));
    return courses.length;
  }

  function exportUniversity() {
    const sel = el('select', { id: 'expDept', 'aria-label': 'القسم' },
      el('option', { value: '__all' }, 'جميع الأقسام (' + index.courses.size + ' مقرر)'),
      index.depts.map((d) => el('option', { value: d.name, selected: d.name === (state.dept || state.browseDept) }, d.name + ' (' + d.courses.length + ')')));
    const body = el('div', null,
      el('p', { class: 'hint', style: 'margin-top:0', text: 'يحوّل جدول الجامعة إلى قائمة مرتبة بتصميم جدولي: لكل مقرر شعبه بأوقاتها ومحاضريها وقاعاتها وسعتها. اختر القسم ثم احفظه PDF من نافذة الطباعة.' }),
      el('div', { class: 'field' }, el('label', { for: 'expDept', text: 'القسم' }), sel));
    openModal('تصدير جدول الجامعة', body, [
      { label: 'تنزيل PDF', cls: 'btn-primary', fn: () => printUniversity(sel.value) },
      { label: 'إلغاء' },
    ]);
  }

  function printUniversity(deptName) {
    const n = buildUniPrint(deptName);
    if (!n) return toast('لا توجد مقررات لهذا القسم');
    document.body.classList.add('printing-uni');
    const done = () => { document.body.classList.remove('printing-uni'); $('uniPrint').replaceChildren(); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    toast('اختر «حفظ بصيغة PDF» من نافذة الطباعة');
    setTimeout(() => window.print(), 250);
  }

  /* ====================== حفظ كصورة / PDF ====================== */
  function drawScheduleCanvas(logoImg) {
    const secs = state.schedule;
    const rng = C.timeRange(secs, 8, 16);
    const hours = (rng.end - rng.start) / 60;
    const S = 2, W = 1400, headH = 90, dayH = 44, timeW = 80, hp = 72;
    const H = headH + dayH + hours * hp + 76;
    const cv = document.createElement('canvas');
    cv.width = W * S; cv.height = H * S;
    const g = cv.getContext('2d');
    g.scale(S, S);
    const font = getComputedStyle(document.body).fontFamily;
    g.direction = 'rtl';
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    g.textBaseline = 'middle';
    g.fillStyle = '#1d4fa3'; g.font = '700 30px ' + font; g.textAlign = 'right';
    g.fillText('جدولي', W - 30, 38);
    if (logoImg && logoImg.naturalWidth) {
      const lh = 76, lw = (logoImg.naturalWidth / logoImg.naturalHeight) * lh;
      g.drawImage(logoImg, 24, 8, Math.min(lw, 260), lh);
    }
    g.fillStyle = '#55657d'; g.font = '500 17px ' + font;
    const conf = C.scheduleConflicts(secs).length;
    g.fillText(secs.length + ' مواد · ' + C.totalHours(secs) + ' ساعة معتمدة · ' + (conf ? 'يوجد ' + conf + ' تعارض' : 'لا توجد تعارضات'), W - 30, 70);
    const x0 = 20, x1 = W - 20 - timeW;
    const colW = (x1 - x0) / 5;
    const colX = (d) => x1 - (d + 1) * colW; // الأحد في أقصى اليمين
    const top = headH;
    g.fillStyle = '#f3f7fd'; g.fillRect(x0, top, W - 40, dayH);
    g.strokeStyle = '#dbe4f0'; g.lineWidth = 1;
    g.textAlign = 'center';
    g.fillStyle = '#12366e'; g.font = '700 18px ' + font;
    C.DAYS.forEach((d) => g.fillText(d.name, colX(d.id) + colW / 2, top + dayH / 2));
    g.fillText('الوقت', W - 20 - timeW / 2, top + dayH / 2);
    const gy = top + dayH;
    g.font = '500 14px ' + font; g.fillStyle = '#55657d';
    for (let h = 0; h <= hours; h++) {
      const y = gy + h * hp;
      g.beginPath(); g.moveTo(x0, y + .5); g.lineTo(W - 20, y + .5); g.stroke();
      g.direction = 'ltr';
      g.fillText(C.fmtTime(rng.start + h * 60), W - 20 - timeW / 2, y + 12 > gy + hours * hp ? y - 10 : y + 12);
      g.direction = 'rtl';
    }
    for (let d = 0; d <= 5; d++) { const x = x0 + d * colW; g.beginPath(); g.moveTo(x + .5, top); g.lineTo(x + .5, gy + hours * hp); g.stroke(); }
    g.beginPath(); g.moveTo(W - 20 - timeW + .5, top); g.lineTo(W - 20 - timeW + .5, gy + hours * hp); g.stroke();
    g.strokeRect(x0 + .5, top + .5, W - 40, dayH + hours * hp);

    const fills = ['#dbe8fb', '#cfe3f7', '#e6eefb', '#d3e0f7', '#e1ecf6'];
    const strokes = ['#3b78d8', '#2f86c8', '#5a7fd0', '#2a5bb5', '#4b93bd'];
    const confSet = new Set();
    for (const cf of C.scheduleConflicts(secs)) { confSet.add(cf.a.uid); confSet.add(cf.b.uid); }
    function fit(text, maxW) {
      if (g.measureText(text).width <= maxW) return text;
      let t = text;
      while (t.length > 1 && g.measureText(t + '…').width > maxW) t = t.slice(0, -1);
      return t + '…';
    }
    for (const s of secs) {
      const ci = Number(colorClass(s.code || s.name).slice(1)) - 1;
      for (const m of C.groupMeetings(s)) {
        const x = colX(m.day) + 4, w = colW - 8;
        const y = gy + ((m.start - rng.start) / 60) * hp + 2, h = ((m.end - m.start) / 60) * hp - 4;
        g.fillStyle = confSet.has(s.uid) ? '#fdecec' : fills[ci];
        g.strokeStyle = confSet.has(s.uid) ? '#d64545' : strokes[ci];
        g.lineWidth = 1.5;
        g.beginPath(); g.roundRect(x, y, w, h, 8); g.fill(); g.stroke();
        g.fillStyle = confSet.has(s.uid) ? '#9b1c1c' : '#12366e';
        g.textAlign = 'right';
        g.font = '700 15px ' + font;
        g.fillText(fit(s.name, w - 16), x + w - 8, y + 16);
        g.font = '500 13px ' + font;
        if (h > 40) g.fillText(secLabel(s) + (s.crn ? ' · CRN ' + s.crn : ''), x + w - 8, y + 36);
        if (h > 58) { g.direction = 'ltr'; g.textAlign = 'right'; g.fillText(rangeText(m.start, m.end), x + w - 8, y + 54); g.direction = 'rtl'; }
      }
    }
    g.fillStyle = '#55657d'; g.font = '400 13px ' + font; g.textAlign = 'center';
    g.fillText('أداة تخطيط فقط — تأكد من بيانات التسجيل الرسمية في نظام الجامعة', W / 2, H - 46);
    g.fillStyle = '#1d4fa3'; g.font = '500 16px ' + font;
    g.fillText('سبحان الله وبحمده، سبحان الله العظيم · أستغفر الله وأتوب إليه · اللهم صلِّ وسلِّم على نبينا محمد', W / 2, H - 20);
    return cv;
  }

  function loadLogo() {
    return new Promise((res) => {
      const img = new Image();
      img.onload = () => res(img);
      img.onerror = () => res(null);
      img.src = window.JADWALI_LOGO || 'assets/logo.png';
    });
  }

  async function savePng() {
    if (!state.schedule.length) return toast('أضف مادة أولًا');
    try { await document.fonts.ready; } catch (e) { /* لا شيء */ }
    const logo = await loadLogo();
    const toBlob = (cv) => new Promise((res) => { try { cv.toBlob((b) => res(b), 'image/png'); } catch (e) { res(null); } });
    let blob = await toBlob(drawScheduleCanvas(logo));
    let note = '';
    if (!blob && logo) {
      // فتح الموقع من الملفات مباشرة يمنع المتصفح من تضمين الصور الخارجية في الصورة المصدّرة
      blob = await toBlob(drawScheduleCanvas(null));
      note = ' (دون الشعار، راجع README لتضمينه)';
    }
    if (!blob) return toast('تعذّر إنشاء الصورة');
    const a = el('a', { href: URL.createObjectURL(blob), download: 'jadwali-schedule.png' });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast('تم حفظ الصورة' + note);
  }

    // ملف PDF من صفحة واحدة (A4 بالعرض) يحوي صورة الجدول نفسها، دون مكتبات خارجية
    function jpegToPdf(jpeg, w, h) {
        const pw = 842, ph = 595, m = 24;
        const k = Math.min((pw - 2 * m) / w, (ph - 2 * m) / h);
        const dw = (w * k).toFixed(2), dh = (h * k).toFixed(2);
        const draw = `q ${dw} 0 0 ${dh} ${((pw - w * k) / 2).toFixed(2)} ${((ph - h * k) / 2).toFixed(2)} cm /Im Do Q`;
        const parts = [], offsets = [];
        let size = 0;
        const add = (x) => { const bytes = typeof x === 'string' ? new TextEncoder().encode(x) : x; parts.push(bytes); size += bytes.length; };
        const obj = (body) => { offsets.push(size); add(`${offsets.length} 0 obj\n`); body(); add('\nendobj\n'); };
        add('%PDF-1.4\n');
        obj(() => add('<< /Type /Catalog /Pages 2 0 R >>'));
        obj(() => add('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'));
        obj(() => add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im 4 0 R >> >> /Contents 5 0 R >>`));
        obj(() => { add(`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`); add(jpeg); add('\nendstream'); });
        obj(() => add(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`));
        const xref = size;
        add(`xref\n0 6\n0000000000 65535 f \n${offsets.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
        return new Blob(parts, { type: 'application/pdf' });
    }

    async function saveSchedulePdf() {
        if (!state.schedule.length) return toast('أضف مادة أولًا');
        try { await document.fonts.ready; } catch (e) { /* لا شيء */ }
        const logo = await loadLogo();
        let canvas, url;
        try {
            canvas = drawScheduleCanvas(logo);
            url = canvas.toDataURL('image/jpeg', 0.95);
        } catch (e) { return toast('تعذّر إنشاء ملف PDF'); }
        const jpeg = Uint8Array.from(atob(url.split(',')[1]), (c) => c.charCodeAt(0));
        const a = el('a', { href: URL.createObjectURL(jpegToPdf(jpeg, canvas.width, canvas.height)), download: 'jadwali-schedule.pdf' });
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        toast('تم حفظ ملف PDF');
    }

  function savePdf() {
    if (!state.schedule.length) return toast('أضف مادة أولًا');
    document.body.classList.add('printing');
    const done = () => { document.body.classList.remove('printing'); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    toast('اختر «حفظ بصيغة PDF» من نافذة الطباعة');
    setTimeout(() => window.print(), 250);
  }

  function copyAllCrn() {
    const list = C.crnList(state.schedule);
    if (!list.length) return toast('لا توجد أرقام CRN في جدولك');
    copyText(list.join(', '), 'تم نسخ ' + list.length + ' من أرقام CRN');
  }

  /* ====================== إعادة التعيين ====================== */
  function resetAll() {
    if (!state.schedule.length && !state.sections.length) { resetManualForm(); show('welcome'); return; }
    openModal('مسح الجدول والبدء من جديد', el('p', { text: 'سيتم حذف جميع المواد التي أضفتها والبيانات المرفوعة من هذه الجلسة. لا يمكن التراجع عن ذلك.' }), [
      { label: 'نعم، امسح كل شيء', cls: 'btn-danger', fn: () => {
        state.searchMode = 'course'; state.doctor = ''; state.pool = []; state.basket = []; state.passed = []; state.excluded = []; state.genResult = null; state.genDept = null; state.prefs = { noDays: [], minStart: '', maxEnd: '' }; state.schedule = []; state.sections = []; state.dept = ''; state.browseDept = ''; state.courseCode = ''; state.query = ''; state.fileView = 'upload'; state.notice = '';
        rebuildIndex();
        try { sessionStorage.removeItem(STORE); } catch (e) { /* لا شيء */ }
        resetManualForm(); setStatus(''); renderAll(); show('welcome'); toast('تم المسح');
      } },
      { label: 'إلغاء' },
    ]);
  }

  /* ====================== التهيئة ====================== */
  function init() {
    if (window.JADWALI_LOGO) document.querySelectorAll('.print-logo').forEach((im) => (im.src = window.JADWALI_LOGO));
    ['logo', 'welcomeLogo'].forEach((id) => {
      const logo = $(id);
      if (window.JADWALI_LOGO) logo.src = window.JADWALI_LOGO;
      logo.addEventListener('load', () => (logo.hidden = false));
      logo.addEventListener('error', () => (logo.hidden = true));
      if (logo.complete && logo.naturalWidth) logo.hidden = false;
    });

    $('goManual').addEventListener('click', () => { show('planner'); setMethod('manual'); renderAll(); });
    $('goUpload').addEventListener('click', () => { startFileMode(); renderAll(); });
    $('btnHome').addEventListener('click', () => show('welcome'));
    $('btnReset').addEventListener('click', resetAll);
    $('planBack').addEventListener('click', () => { show('planner'); setMethod('plans'); });
    $('tabManual').addEventListener('click', () => setMethod('manual'));
    $('tabFile').addEventListener('click', () => {
      if (!state.sections.length) state.fileView = 'upload';
      else if (!state.dept && state.fileView === 'upload') state.fileView = 'pickDept';
      setMethod('file');
    });
    $('tabGen').addEventListener('click', () => setMethod('gen'));
    $('tabPlans').addEventListener('click', () => setMethod('plans'));
    $('manualForm').addEventListener('submit', submitManual);
    $('manualCancel').addEventListener('click', cancelEdit);
    $('addMeetRow').addEventListener('click', () => { state.meetRows.push(newMeetRow()); renderMeetRows(); });
    $('uploadBack').addEventListener('click', () => { state.fileView = state.dept ? 'courses' : 'pickDept'; renderFile(); });
    $('btnCopyAll').addEventListener('click', copyAllCrn);
    $('btnPng').addEventListener('click', savePng);
    $('btnPdf').addEventListener('click', savePdf);
    $('btnSchedulePdf').addEventListener('click', saveSchedulePdf);

    const input = $('fileInput');
    input.addEventListener('change', () => { handleFile(input.files[0]); input.value = ''; });
    const drop = $('drop');
    ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
    drop.addEventListener('drop', (e) => handleFile(e.dataTransfer.files[0]));

    const had = load();
    state.meetRows = [newMeetRow()];
    rebuildIndex();
    resetManualForm();
    renderAll();
    if (had && (state.schedule.length || state.sections.length)) {
      show('planner');
      setMethod(state.sections.length ? 'file' : 'manual');
      if (state.sections.length) { state.fileView = state.dept ? 'courses' : 'pickDept'; renderFile(); }
    } else show('welcome');
  }

  init();

  // للاختبار الآلي فقط
  window.__jadwali = { state, tryAdd, handleFile, buildUniPrint };
})();
