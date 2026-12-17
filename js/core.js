/*
 * جدولي – Jadwali : النواة (منطق صرف بلا واجهة)
 * ------------------------------------------------
 * - الأوقات والتعارضات
 * - قراءة جدول الجامعة من عناصر PDF (إحداثيات) ومن صفوف Excel
 * - تجميع الصفوف في شعب (CRN واحد = شعبة واحدة بعدة مواعيد)
 * - فهرس الأقسام والمقررات وقيود القسم
 *
 * يعمل في المتصفح (window.JadwaliCore) وفي Node (require / import).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.JadwaliCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ============================== الأيام ============================== */
  const DAYS = [
    { id: 0, name: 'الأحد', letter: 'ح' },
    { id: 1, name: 'الاثنين', letter: 'ن' },
    { id: 2, name: 'الثلاثاء', letter: 'ث' },
    { id: 3, name: 'الأربعاء', letter: 'ر' },
    { id: 4, name: 'الخميس', letter: 'خ' },
  ];

  /* ============================== النصوص ============================== */
  const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
  const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

  function toWesternDigits(s) {
    return String(s == null ? '' : s)
      .replace(/[٠-٩]/g, (d) => AR_DIGITS.indexOf(d))
      .replace(/[۰-۹]/g, (d) => FA_DIGITS.indexOf(d));
  }

  /** تنظيف نص خلية: تطبيع الأشكال التقديمية للحروف العربية وإزالة علامات الاتجاه. */
  function cleanText(s) {
    return String(s == null ? '' : s)
      .normalize('NFKC')
      .replace(/[​-‏‪-‮⁦-⁩﻿]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /** مفتاح بحث/مطابقة: يتجاهل التشكيل والهمزات والتاء المربوطة والأرقام العربية والرموز. */
  function searchKey(s) {
    return toWesternDigits(cleanText(s))
      .toLowerCase()
      .replace(/[ً-ٰٟـ]/g, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ة/g, 'ه')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  }

  /* ============================== الأوقات ============================== */
  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function fmtTime(mins) {
    return pad2(Math.floor(mins / 60)) + ':' + pad2(mins % 60);
  }

  function fmtRange(start, end) {
    return fmtTime(start) + ' – ' + fmtTime(end);
  }

  function toMinutes(h, m) {
    h = +h;
    m = +m;
    if (!(h >= 0 && h <= 24) || !(m >= 0 && m < 60)) return null;
    if (h === 24 && m !== 0) return null;
    return h * 60 + m;
  }

  /** "0800 - 0940" | "8:00-9:40" | "٠٨٠٠ - ٠٩٤٠" ← → [{start,end}] */
  function parseTimeRanges(text) {
    const t = toWesternDigits(cleanText(text)).replace(/[–—−‒]/g, '-');
    const re = /(\d{1,2})\s*[:.]?\s*(\d{2})\s*(?:-|إلى|الى|to)\s*(\d{1,2})\s*[:.]?\s*(\d{2})/gi;
    const out = [];
    let m;
    while ((m = re.exec(t))) {
      const start = toMinutes(m[1], m[2]);
      const end = toMinutes(m[3], m[4]);
      if (start != null && end != null && end > start) out.push({ start, end });
    }
    return out;
  }

  function parseSingleTime(text) {
    const t = toWesternDigits(cleanText(text));
    const m = t.match(/^(\d{1,2})\s*[:.]?\s*(\d{2})$/);
    return m ? toMinutes(m[1], m[2]) : null;
  }

  /* ============================== التعارضات ============================== */
  function meetingsOverlap(a, b) {
    return a.day === b.day && a.start < b.end && b.start < a.end;
  }

  /**
   * يفحص شعبة مرشّحة مقابل شعب الجدول. يقارن كل مواعيد كل الشعب (لا رقم الشعبة).
   * التلامس (نهاية = بداية) لا يعدّ تعارضًا.
   * يعيد مصفوفة: [{ other, items:[{day,from,to,mine,theirs}] }]
   */
  function findConflicts(candidate, scheduleSections, opts) {
    const ignore = new Set((opts && opts.ignoreUids) || []);
    const result = [];
    for (const other of scheduleSections) {
      if (other.uid === candidate.uid || ignore.has(other.uid)) continue;
      const items = [];
      for (const ma of candidate.meetings || []) {
        for (const mb of other.meetings || []) {
          if (meetingsOverlap(ma, mb)) {
            items.push({
              day: ma.day,
              from: Math.max(ma.start, mb.start),
              to: Math.min(ma.end, mb.end),
              mine: ma,
              theirs: mb,
            });
          }
        }
      }
      if (items.length) {
        items.sort((x, y) => x.day - y.day || x.from - y.from);
        result.push({ other, items });
      }
    }
    return result;
  }

  /** كل التعارضات الحالية داخل الجدول (للملخص). */
  function scheduleConflicts(sections) {
    const out = [];
    for (let i = 0; i < sections.length; i++) {
      for (let j = i + 1; j < sections.length; j++) {
        const c = findConflicts(sections[i], [sections[j]]);
        if (c.length) out.push({ a: sections[i], b: sections[j], items: c[0].items });
      }
    }
    return out;
  }

  /** مواعيد داخلية متداخلة داخل الشعبة نفسها (إدخال يدوي خاطئ). */
  function selfOverlap(meetings) {
    for (let i = 0; i < meetings.length; i++) {
      for (let j = i + 1; j < meetings.length; j++) {
        if (meetingsOverlap(meetings[i], meetings[j])) return [meetings[i], meetings[j]];
      }
    }
    return null;
  }

  /** دمج المواعيد المتطابقة (نفس اليوم والوقت) مع جمع القاعات والمحاضرين. */
  function groupMeetings(section) {
    const map = new Map();
    for (const m of section.meetings || []) {
      const key = m.day + '|' + m.start + '|' + m.end;
      let g = map.get(key);
      if (!g) {
        g = { day: m.day, start: m.start, end: m.end, buildings: [], rooms: [], instructors: [] };
        map.set(key, g);
      }
      if (m.building && !g.buildings.includes(m.building)) g.buildings.push(m.building);
      if (m.room && !g.rooms.includes(m.room)) g.rooms.push(m.room);
      if (m.instructor && !g.instructors.includes(m.instructor)) g.instructors.push(m.instructor);
    }
    return [...map.values()].sort((a, b) => a.day - b.day || a.start - b.start);
  }

  /* ============================== قيود القسم ============================== */
  /** "الهندسة الزراعية - تضمين" → [{dept, mode}] */
  function parseRestriction(raw) {
    const text = cleanText(raw);
    if (!text) return [];
    const parts = text.split(/\s*[;؛\n|]\s*/).filter(Boolean);
    const out = [];
    for (const p of parts) {
      let mode = 'include';
      let dept = p;
      const m = p.match(/^(.*?)\s*[-–—]\s*(تضمين|استثناء|استبعاد|إستثناء)\s*$/);
      if (m) {
        dept = m[1].trim();
        mode = m[2] === 'تضمين' ? 'include' : 'exclude';
      }
      if (dept) out.push({ dept, mode });
    }
    return out;
  }

  /**
   * هل الشعبة مناسبة لقسم الطالب؟
   * status: 'none' (بلا قيود) | 'unknown' (لم يحدَّد قسم الطالب) | 'match' | 'mismatch'
   */
  function restrictionInfo(section, studentDept) {
    const rs = section.restrictions || [];
    const include = rs.filter((r) => r.mode === 'include').map((r) => r.dept);
    const exclude = rs.filter((r) => r.mode === 'exclude').map((r) => r.dept);
    if (!rs.length) return { status: 'none', include, exclude };
    if (!studentDept) return { status: 'unknown', include, exclude };
    const key = searchKey(studentDept);
    let ok = true;
    if (include.length && !include.some((d) => searchKey(d) === key)) ok = false;
    if (exclude.some((d) => searchKey(d) === key)) ok = false;
    return { status: ok ? 'match' : 'mismatch', include, exclude };
  }

  function restrictionWarning(info) {
    if (info.status !== 'mismatch') return '';
    if (info.include.length) {
      return (
        'تنبيه: هذه الشعبة مرتبطة بقيود قسم ' +
        info.include.join(' و') +
        '، وقد لا تكون متاحة للتسجيل لطلاب قسمك في النظام الجامعي.'
      );
    }
    return 'تنبيه: هذه الشعبة تستثني طلاب قسمك بحسب قيود القسم في الملف (' + info.exclude.join(' و') + ').';
  }

  /* ============================== بناء الشعب ============================== */
  function cmpNatural(a, b) {
    return String(a).localeCompare(String(b), 'en', { numeric: true });
  }

  function numOrNull(v) {
    const t = toWesternDigits(cleanText(v));
    if (t === '' || !/^-?\d+(\.\d+)?$/.test(t)) return null;
    return parseFloat(t);
  }

  /**
   * سجلات (صف = موعد واحد) → شعب. الصفوف المتكررة بنفس CRN تُجمَّع في شعبة واحدة.
   * record: { crn, code, name, hours, college, restriction, group, activity, link, linked,
   *           capacity, enrolled, building, room, instructor, meetings:[{day,start,end}] }
   */
  function recordsToSections(records, source) {
    const map = new Map();
    for (const r of records) {
      const crn = r.crn ? String(r.crn) : '';
      const code = r.code ? String(r.code) : '';
      if (!code && !crn) continue;
      const key = crn ? crn + '|' + code : 'g|' + code + '|' + (r.group || '');
      let s = map.get(key);
      if (!s) {
        s = {
          id: 'f:' + key,
          source: source || 'file',
          crn,
          code,
          name: '',
          hours: null,
          group: '',
          college: '',
          restrictionRaw: '',
          restrictions: [],
          activity: '',
          link: '',
          linked: '',
          capacity: null,
          enrolled: null,
          instructors: [],
          meetings: [],
        };
        map.set(key, s);
      }
      const name = cleanText(r.name);
      if (name.length > s.name.length) s.name = name;
      if (s.hours == null && r.hours != null) s.hours = r.hours;
      if (!s.group && r.group) s.group = String(r.group);
      if (!s.college && r.college) s.college = cleanText(r.college);
      if (!s.activity && r.activity) s.activity = cleanText(r.activity);
      if (!s.link && r.link) s.link = cleanText(r.link);
      if (!s.linked && r.linked) s.linked = cleanText(r.linked);
      if (s.capacity == null && r.capacity != null) s.capacity = r.capacity;
      if (s.enrolled == null && r.enrolled != null) s.enrolled = r.enrolled;
      if (r.restriction) {
        for (const rs of parseRestriction(r.restriction)) {
          if (!s.restrictions.some((x) => x.dept === rs.dept && x.mode === rs.mode)) s.restrictions.push(rs);
        }
        const raw = cleanText(r.restriction);
        if (!s.restrictionRaw) s.restrictionRaw = raw;
        else if (!s.restrictionRaw.includes(raw)) s.restrictionRaw += ' ؛ ' + raw;
      }
      const inst = cleanText(r.instructor);
      const instOk = inst && inst !== '0' ? inst : '';
      if (instOk && !s.instructors.includes(instOk)) s.instructors.push(instOk);
      for (const m of r.meetings || []) {
        const mm = {
          day: m.day,
          start: m.start,
          end: m.end,
          building: cleanText(r.building),
          room: cleanText(r.room),
          instructor: instOk,
        };
        const dup = s.meetings.some(
          (x) => x.day === mm.day && x.start === mm.start && x.end === mm.end && x.room === mm.room && x.building === mm.building
        );
        if (!dup) s.meetings.push(mm);
      }
    }
    const out = [...map.values()];
    for (const s of out) s.meetings.sort((a, b) => a.day - b.day || a.start - b.start);
    return out;
  }

  /* ============================== قراءة PDF ============================== */
  const PDF_HEADER_LABELS = [
    ['crn', /^crn$/i],
    ['code', /^رقم$/],
    ['name', /^[إاأ]سم$/],
    ['college', /^الكلية$/],
    ['restr', /^قيود/],
    ['group', /^(ال)?مجموع|^الشعبة$/],
    ['act', /^(ال)?نشاط$/],
    ['link', /^الرابط$/],
    ['linked', /^مرتبط/],
    ['cap', /^السعة$/],
    ['enr', /^المسجلين$/],
    ['bld', /^(ال)?مبنى$/],
    ['room', /^(ال)?قاعة$/],
    ['d0', /^ح$|^الأحد$|^الاحد$/],
    ['d1', /^ن$|^الاثنين$|^الإثنين$/],
    ['d2', /^ث$|^الثلاثاء$/],
    ['d3', /^ر$|^الأربعاء$|^الاربعاء$/],
    ['d4', /^خ$|^الخميس$/],
    ['inst', /^(ال)?محاضر$/],
  ];

  function headerLabel(text) {
    for (const [lab, re] of PDF_HEADER_LABELS) if (re.test(text)) return lab;
    return null;
  }

  function dayOfLabel(lab) {
    const m = /^d([0-4])$/.exec(lab || '');
    return m ? +m[1] : -1;
  }

  /** تجميع المجالات الأفقية للنصوص إلى أعمدة (فجوة ≥ gap تفصل عمودين). */
  function buildClusters(items, gap) {
    const iv = items.map((i) => [i.x, i.x + Math.max(i.w, 0.5)]).sort((a, b) => a[0] - b[0]);
    const out = [];
    for (const [a, b] of iv) {
      const last = out[out.length - 1];
      if (last && a <= last.x1 + gap) last.x1 = Math.max(last.x1, b);
      else out.push({ x0: a, x1: b, label: null });
    }
    return out;
  }

  /** يربط ترويسة الجدول (نصوصها وإحداثياتها) بالأعمدة المحسوبة من البيانات نفسها. */
  function labelClusters(clusters, headerItems) {
    const claims = new Map();
    for (const h of headerItems) {
      const lab = headerLabel(h.s);
      if (!lab) continue;
      const hx0 = h.x;
      const hx1 = h.x + h.w;
      let best = -1;
      let bestScore = -Infinity;
      clusters.forEach((c, i) => {
        const ov = Math.min(c.x1, hx1) - Math.max(c.x0, hx0);
        const dist = Math.abs((c.x0 + c.x1) / 2 - (hx0 + hx1) / 2);
        const score = ov > 0 ? 1000 + ov : -dist;
        if (score > bestScore) {
          bestScore = score;
          best = i;
        }
      });
      if (best < 0) continue;
      if (bestScore < 0 && -bestScore > 12) continue;
      const prev = claims.get(best);
      if (!prev || bestScore > prev.score) claims.set(best, { lab, score: bestScore });
    }
    for (const [i, c] of claims) clusters[i].label = c.lab;

    // عمود «الساعات» بلا عنوان في ملف الجامعة: يقع بين رمز المقرر واسم المقرر
    const codeC = clusters.find((c) => c.label === 'code');
    const nameC = clusters.find((c) => c.label === 'name');
    if (codeC && nameC && !clusters.some((c) => c.label === 'hours')) {
      for (const c of clusters) {
        if (c.label) continue;
        const mid = (c.x0 + c.x1) / 2;
        if (mid > nameC.x1 - 1 && mid < codeC.x0 + 1) {
          c.label = 'hours';
          break;
        }
      }
    }
    return clusters;
  }

  function labelAt(clusters, it) {
    const cx = it.x + it.w / 2;
    let best = null;
    let bestD = Infinity;
    for (const c of clusters) {
      if (cx >= c.x0 - 0.6 && cx <= c.x1 + 0.6) return c.label;
      const d = Math.min(Math.abs(cx - c.x0), Math.abs(cx - c.x1));
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    return best && bestD <= 6 ? best.label : null;
  }

  function findPdfLayout(items) {
    const crnHeaders = items.filter((i) => /^crn$/i.test(i.s));
    if (!crnHeaders.length) return null;
    const hdr = crnHeaders.sort((a, b) => b.y - a.y)[0];
    const hy = hdr.y;
    const headerItems = items.filter((i) => Math.abs(i.y - hy) <= 7);
    const labelled = headerItems.filter((i) => headerLabel(i.s)).length;
    if (labelled < 6) return null;
    const body = items.filter((i) => i.y < hy - 7);
    const crnItems = body.filter(
      (i) => /^\d{4,7}$/.test(i.s) && i.x + i.w > hdr.x - 10 && i.x < hdr.x + hdr.w + 10
    );
    if (!crnItems.length) return { hy, headerItems, clusters: null, empty: true };
    const minY = Math.min(...crnItems.map((i) => i.y)) - 12;
    const table = body.filter((i) => i.y >= minY);
    const clusters = labelClusters(buildClusters(table, 1.2), headerItems);
    const has = (l) => clusters.some((c) => c.label === l);
    if (!has('crn') || !has('code') || !has('name') || !clusters.some((c) => dayOfLabel(c.label) >= 0)) return null;
    return { hy, headerItems, clusters, minY, table };
  }

  /**
   * pages: [{ items:[{ str, x, y, w }] }]  (إحداثيات pdf.js: y يزيد نحو الأعلى)
   * يعيد { records, warnings, stats }
   */
  function parsePdfPages(pages) {
    const records = [];
    const warnings = [];
    const stats = { pages: pages.length, pagesRead: 0, rows: 0, skippedRows: 0, badTimes: 0 };
    let lastClusters = null;
    let prev = null;

    pages.forEach((page, pi) => {
      const items = page.items
        .map((i) => ({ s: cleanText(i.str), x: i.x, y: i.y, w: i.w || 0 }))
        .filter((i) => i.s);
      if (!items.length) return;

      let clusters = null;
      let hy;
      let minY;
      const layout = findPdfLayout(items);
      if (layout && layout.clusters) {
        clusters = layout.clusters;
        lastClusters = clusters;
        hy = layout.hy;
        minY = layout.minY;
      } else if (layout && layout.empty) {
        return;
      } else if (lastClusters) {
        clusters = lastClusters;
        const crnC = clusters.find((c) => c.label === 'crn');
        const ys = items
          .filter((i) => /^\d{4,7}$/.test(i.s) && crnC && i.x + i.w > crnC.x0 - 6 && i.x < crnC.x1 + 6)
          .map((i) => i.y);
        if (!ys.length) return;
        hy = Math.max(...items.map((i) => i.y)) + 1;
        minY = Math.min(...ys) - 12;
      } else {
        return;
      }

      stats.pagesRead++;
      const body = items.filter((i) => i.y < hy - 7 && i.y >= minY).sort((a, b) => b.y - a.y);
      const rows = [];
      let cur = null;
      for (const it of body) {
        if (!cur || Math.abs(cur.y - it.y) > 2.2) {
          cur = { y: it.y, cells: {} };
          rows.push(cur);
        }
        const lab = labelAt(clusters, it) || '_';
        (cur.cells[lab] = cur.cells[lab] || []).push(it);
      }

      for (const row of rows) {
        const cell = (lab) =>
          (row.cells[lab] || [])
            .slice()
            .sort((a, b) => b.x - a.x)
            .map((i) => i.s)
            .join(' ')
            .trim();
        const crn = toWesternDigits(cell('crn'));
        const code = cell('code');
        if (!crn || !/^\d{4,7}$/.test(crn) || !code) {
          // سطر ثانٍ لاسم مقرر طويل (التفاف داخل الخلية)
          const labs = Object.keys(row.cells).filter((l) => l !== '_');
          if (prev && labs.length && labs.every((l) => l === 'name')) {
            prev.name = (prev.name + ' ' + cell('name')).trim();
          } else if (Object.keys(row.cells).length >= 2) {
            stats.skippedRows++;
          }
          continue;
        }
        stats.rows++;
        const meetings = [];
        for (const c of clusters) {
          const d = dayOfLabel(c.label);
          if (d < 0) continue;
          const txt = cell(c.label);
          if (!txt) continue;
          const ranges = parseTimeRanges(txt);
          if (!ranges.length) stats.badTimes++;
          for (const r of ranges) meetings.push({ day: d, start: r.start, end: r.end });
        }
        const rec = {
          crn,
          code: code.replace(/\s+/g, '').toUpperCase(),
          name: cell('name'),
          hours: numOrNull(cell('hours')),
          college: cell('college'),
          restriction: cell('restr'),
          group: cell('group'),
          activity: cell('act'),
          link: cell('link'),
          linked: cell('linked'),
          capacity: numOrNull(cell('cap')),
          enrolled: numOrNull(cell('enr')),
          building: cell('bld'),
          room: cell('room'),
          instructor: cell('inst'),
          meetings,
          _page: pi + 1,
        };
        records.push(rec);
        prev = rec;
      }
    });

    if (!records.length) {
      warnings.push('لم أتمكن من التعرف على أعمدة الجدول في ملف PDF. جرّب ملف Excel أو استخدم الإدخال اليدوي.');
    } else {
      if (stats.skippedRows) warnings.push('تعذّرت قراءة ' + stats.skippedRows + ' سطرًا من الملف وتم تجاهلها.');
      if (stats.badTimes) warnings.push('تعذّرت قراءة بعض أوقات المحاضرات، وقد تبدو بعض الشعب بلا موعد.');
    }
    return { records, warnings, stats };
  }

  /* ============================== قراءة Excel (صفوف) ============================== */
  const SHEET_HEADERS = {
    crn: ['crn', 'رقم المرجع', 'رقم الشعبه المرجعي'],
    code: ['رقم المقرر', 'رمز المقرر', 'كود المقرر', 'رمز المادة', 'رقم المادة', 'course', 'course code', 'code', 'subject code'],
    name: ['اسم المقرر', 'اسم المادة', 'المقرر', 'المادة', 'course name', 'course title', 'title'],
    hours: ['الساعات', 'ساعات', 'عدد الساعات', 'الساعات المعتمده', 'س', 'credit', 'credits', 'hours'],
    college: ['الكلية', 'كليه', 'college'],
    restr: ['قيود القسم', 'قيد القسم', 'القسم', 'قيود', 'department', 'dept'],
    group: ['المجموعه', 'مجموعه', 'الشعبه', 'شعبه', 'رقم الشعبه', 'مجموعة', 'section', 'sec', 'group'],
    act: ['نشاط', 'النشاط'],
    link: ['الرابط'],
    linked: ['مرتبط مع', 'مرتبط'],
    cap: ['السعه', 'capacity'],
    enr: ['المسجلين', 'عدد المسجلين', 'enrolled', 'registered'],
    bld: ['مبني', 'المبني', 'building'],
    room: ['قاعه', 'القاعه', 'room', 'hall'],
    inst: ['المحاضر', 'اسم المحاضر', 'المدرس', 'اسم المدرس', 'instructor', 'lecturer'],
    dayOne: ['اليوم', 'الايام', 'days', 'day'],
    timeOne: ['الوقت', 'الاوقات', 'time', 'times'],
    startT: ['من', 'بدايه', 'وقت البدايه', 'start', 'start time'],
    endT: ['الي', 'نهايه', 'وقت النهايه', 'end', 'end time'],
  };

  const DAY_HEADER_KEYS = [
    ['ح', 'الاحد', 'sun', 'sunday'],
    ['ن', 'الاثنين', 'الاتنين', 'mon', 'monday'],
    ['ث', 'الثلاثاء', 'tue', 'tuesday'],
    ['ر', 'الاربعاء', 'wed', 'wednesday'],
    ['خ', 'الخميس', 'thu', 'thursday'],
  ];

  const SHEET_LOOKUP = (function () {
    const m = new Map();
    for (const [key, list] of Object.entries(SHEET_HEADERS)) for (const h of list) m.set(searchKey(h), key);
    return m;
  })();

  const DAY_LOOKUP = (function () {
    const m = new Map();
    DAY_HEADER_KEYS.forEach((list, d) => list.forEach((h) => m.set(searchKey(h), d)));
    return m;
  })();

  function dayFromText(text) {
    const k = searchKey(text);
    if (DAY_LOOKUP.has(k)) return DAY_LOOKUP.get(k);
    return -1;
  }

  /** نص أيام مثل "ح ن ث" أو "الأحد والثلاثاء" → [0,1,2] */
  function daysFromText(text) {
    const t = searchKey(text);
    if (!t) return [];
    const out = [];
    const words = t.split(' ').filter(Boolean);
    for (const w of words) {
      const stripped = w.replace(/^و(?=ال)/, '');
      if (DAY_LOOKUP.has(stripped)) out.push(DAY_LOOKUP.get(stripped));
      else if (/^[حنثرخ]+$/.test(w) && w.length <= 5) {
        for (const ch of w) out.push(DAY_LOOKUP.get(ch));
      }
    }
    return [...new Set(out)];
  }

  function detectSheetHeader(rows) {
    let best = null;
    const limit = Math.min(rows.length, 40);
    for (let r = 0; r < limit; r++) {
      const row = rows[r] || [];
      const map = {};
      const days = {};
      let score = 0;
      row.forEach((cell, c) => {
        const k = searchKey(cell);
        if (!k) return;
        if (DAY_LOOKUP.has(k)) {
          const d = DAY_LOOKUP.get(k);
          if (!(d in days)) {
            days[d] = c;
            score++;
          }
          return;
        }
        const key = SHEET_LOOKUP.get(k);
        if (key && !(key in map)) {
          map[key] = c;
          score++;
        }
      });
      const hasCore = 'code' in map || 'crn' in map;
      const hasTime = Object.keys(days).length > 0 || 'timeOne' in map || 'startT' in map;
      if (hasCore && hasTime && score >= 4 && (!best || score > best.score)) best = { row: r, map, days, score };
    }
    return best;
  }

  /**
   * rows: مصفوفة صفوف (كل صف مصفوفة خلايا) كما تعطيها مكتبة قراءة Excel.
   * يعيد { records, warnings, stats } أو records فارغة إن لم تُعرف الأعمدة.
   */
  function parseSheetRows(rows) {
    const warnings = [];
    const stats = { rows: 0, skippedRows: 0, badTimes: 0 };
    const hdr = detectSheetHeader(rows || []);
    if (!hdr) return { records: [], warnings: [], stats, noHeader: true };
    const { map, days } = hdr;

    // عمود الساعات بلا عنوان: يقع بين رمز المقرر واسم المقرر
    if (!('hours' in map) && 'code' in map && 'name' in map && Math.abs(map.code - map.name) === 2) {
      map.hours = (map.code + map.name) / 2;
    }

    const records = [];
    for (let r = hdr.row + 1; r < rows.length; r++) {
      const row = rows[r] || [];
      const get = (key) => (key in map ? cleanText(row[map[key]]) : '');
      if (!row.some((c) => cleanText(c))) continue;
      const crn = toWesternDigits(get('crn')).replace(/\D/g, '');
      const code = get('code');
      if (!crn && !code) {
        stats.skippedRows++;
        continue;
      }
      if (!code) {
        stats.skippedRows++;
        continue;
      }
      stats.rows++;
      const meetings = [];
      for (const [d, c] of Object.entries(days)) {
        const txt = cleanText(row[c]);
        if (!txt) continue;
        const ranges = parseTimeRanges(txt);
        if (!ranges.length) stats.badTimes++;
        for (const x of ranges) meetings.push({ day: +d, start: x.start, end: x.end });
      }
      if (!Object.keys(days).length) {
        const dayList = daysFromText(get('dayOne'));
        let ranges = parseTimeRanges(get('timeOne'));
        if (!ranges.length && 'startT' in map && 'endT' in map) {
          const a = parseSingleTime(get('startT'));
          const b = parseSingleTime(get('endT'));
          if (a != null && b != null && b > a) ranges = [{ start: a, end: b }];
        }
        if (dayList.length && ranges.length) {
          for (const d of dayList) for (const x of ranges) meetings.push({ day: d, start: x.start, end: x.end });
        } else if (get('dayOne') || get('timeOne')) stats.badTimes++;
      }
      records.push({
        crn,
        code: code.replace(/\s+/g, '').toUpperCase(),
        name: get('name'),
        hours: numOrNull(get('hours')),
        college: get('college'),
        restriction: get('restr'),
        group: get('group'),
        activity: get('act'),
        link: get('link'),
        linked: get('linked'),
        capacity: numOrNull(get('cap')),
        enrolled: numOrNull(get('enr')),
        building: get('bld'),
        room: get('room'),
        instructor: get('inst'),
        meetings,
      });
    }
    if (stats.skippedRows) warnings.push('تعذّرت قراءة ' + stats.skippedRows + ' صفًا من الملف وتم تجاهلها.');
    if (stats.badTimes) warnings.push('تعذّرت قراءة بعض أوقات المحاضرات، وقد تبدو بعض الشعب بلا موعد.');
    return { records, warnings, stats };
  }

  /* ============================== الفهرس ============================== */
  const NO_DEPT = 'بدون قيد قسم';

  function mergeSections(existing, incoming) {
    const map = new Map();
    for (const s of existing || []) map.set(s.id, s);
    let added = 0;
    for (const s of incoming) {
      if (!map.has(s.id)) added++;
      map.set(s.id, s);
    }
    return { sections: [...map.values()], added };
  }

  /** يبني فهرس المقررات والأقسام من قائمة الشعب (لا تكرار للمقرر ولا للقسم). */
  function buildIndex(sections) {
    const courses = new Map();
    for (const s of sections) {
      let c = courses.get(s.code);
      if (!c) {
        c = { code: s.code, name: s.name, hours: s.hours, sections: [], depts: new Set() };
        courses.set(s.code, c);
      }
      c.sections.push(s);
      if ((s.name || '').length > (c.name || '').length) c.name = s.name;
      if (c.hours == null && s.hours != null) c.hours = s.hours;
      const inc = (s.restrictions || []).filter((r) => r.mode === 'include');
      if (!inc.length) c.depts.add(NO_DEPT);
      else inc.forEach((r) => c.depts.add(r.dept));
    }
    for (const c of courses.values()) c.sections.sort((a, b) => cmpNatural(a.group, b.group) || cmpNatural(a.crn, b.crn));

    const depts = new Map();
    for (const c of courses.values()) {
      for (const d of c.depts) {
        let e = depts.get(d);
        if (!e) {
          e = { name: d, courses: [] };
          depts.set(d, e);
        }
        e.courses.push(c);
      }
    }
    const deptList = [...depts.values()].sort((a, b) => {
      if (a.name === NO_DEPT) return 1;
      if (b.name === NO_DEPT) return -1;
      return a.name.localeCompare(b.name, 'ar');
    });
    for (const d of deptList) d.courses.sort((a, b) => cmpNatural(a.code, b.code));
    return { courses, depts: deptList };
  }

  function filterCourses(courses, query) {
    const q = searchKey(query);
    if (!q) return courses;
    const terms = q.split(' ');
    return courses.filter((c) => {
      const hay = searchKey(c.name) + ' ' + searchKey(c.code);
      return terms.every((t) => hay.includes(t));
    });
  }

  /* ============================== الجدول والملخص ============================== */
  function totalHours(sections) {
    let sum = 0;
    for (const s of sections) if (typeof s.hours === 'number') sum += s.hours;
    return Math.round(sum * 100) / 100;
  }

  function crnList(sections) {
    const out = [];
    for (const s of sections) if (s.crn && !out.includes(s.crn)) out.push(s.crn);
    return out;
  }

  /** نطاق ساعات الجدول المعروض (بالدقائق، مقرّب لساعات كاملة). */
  function timeRange(sections, defStart, defEnd) {
    let lo = Infinity;
    let hi = -Infinity;
    for (const s of sections) {
      for (const m of s.meetings || []) {
        lo = Math.min(lo, m.start);
        hi = Math.max(hi, m.end);
      }
    }
    if (lo === Infinity) return { start: defStart * 60, end: defEnd * 60 };
    const start = Math.min(Math.floor(lo / 60) * 60, defStart * 60);
    const end = Math.max(Math.ceil(hi / 60) * 60, defEnd * 60);
    return { start, end: Math.min(end, 24 * 60) };
  }

  /** تحقق من بيانات الإدخال اليدوي. يعيد { error, section }. */
  function buildManualSection(input, uid) {
    const name = cleanText(input.name);
    const code = cleanText(input.code).replace(/\s+/g, '').toUpperCase();
    if (!name) return { error: 'أدخل اسم المقرر.' };
    const hours = input.hours === '' || input.hours == null ? null : numOrNull(input.hours);
    if (input.hours !== '' && input.hours != null && (hours == null || hours < 0 || hours > 30))
      return { error: 'عدد الساعات غير صحيح.' };
    const meetings = [];
    for (const row of input.meetings || []) {
      const days = row.days || [];
      if (!days.length && !row.start && !row.end) continue;
      if (!days.length) return { error: 'اختر يومًا واحدًا على الأقل لكل موعد.' };
      const a = parseSingleTime(row.start);
      const b = parseSingleTime(row.end);
      if (a == null || b == null) return { error: 'أدخل وقت البداية والنهاية لكل موعد.' };
      if (b <= a) return { error: 'وقت النهاية يجب أن يكون بعد وقت البداية.' };
      for (const d of days) {
        meetings.push({
          day: d,
          start: a,
          end: b,
          building: cleanText(row.building),
          room: cleanText(row.room),
          instructor: '',
        });
      }
    }
    if (!meetings.length) return { error: 'أضف موعدًا واحدًا على الأقل (يوم ووقت).' };
    const dup = selfOverlap(meetings);
    if (dup) return { error: 'يوجد موعدان متداخلان في اليوم نفسه داخل هذه المادة.' };
    const doctor = cleanText(input.instructor);
    const restrictionRaw = cleanText(input.dept);
    return {
      section: {
        id: uid,
        uid,
        source: 'manual',
        crn: toWesternDigits(cleanText(input.crn)).replace(/\D/g, ''),
        code,
        name,
        hours,
        group: cleanText(input.group),
        college: '',
        restrictionRaw,
        restrictions: [],
        activity: '',
        link: '',
        linked: '',
        capacity: null,
        enrolled: null,
        instructors: doctor ? [doctor] : [],
        meetings,
      },
    };
  }


  /* ============================== تكوين الجداول ============================== */
  function sectionsConflict(a, b) {
    for (const x of a.meetings || []) for (const y of b.meetings || []) if (meetingsOverlap(x, y)) return true;
    return false;
  }

  /** مقاييس جدول: أيام الدوام، الفراغات بين المحاضرات، أبكر بداية، أتأخر نهاية. */
  function scheduleMetrics(sections) {
    const byDay = new Map();
    for (const s of sections) for (const m of s.meetings || []) {
      if (!byDay.has(m.day)) byDay.set(m.day, []);
      byDay.get(m.day).push([m.start, m.end]);
    }
    let gaps = 0, earliest = Infinity, latest = -Infinity;
    for (const list of byDay.values()) {
      list.sort((a, b) => a[0] - b[0]);
      for (let i = 1; i < list.length; i++) gaps += Math.max(0, list[i][0] - list[i - 1][1]);
      earliest = Math.min(earliest, list[0][0]);
      latest = Math.max(latest, ...list.map((x) => x[1]));
    }
    return { days: byDay.size, gaps, earliest: earliest === Infinity ? 0 : earliest, latest: latest === -Infinity ? 0 : latest };
  }

  const GEN_SORTS = {
    days: (a, b) => a.m.days - b.m.days || a.m.gaps - b.m.gaps,
    gaps: (a, b) => a.m.gaps - b.m.gaps || a.m.days - b.m.days,
    late: (a, b) => b.m.earliest - a.m.earliest || a.m.days - b.m.days,
    early: (a, b) => a.m.latest - b.m.latest || a.m.days - b.m.days,
  };

  /**
   * groups: [{ key, name, sections:[...] }]  شعب مرشحة لكل مقرر (يُختار منها شعبة واحدة)
   * fixed : شعب ثابتة (من جدول الطالب الحالي) يجب ألا تتعارض معها الجداول المقترحة
   * opts  : { limit, cap, sort, studentDept, allowMismatch, excluded:Set(uid) }
   * يعيد { results:[{sections,m}], total, truncated, reason }
   */
  function generateSchedules(groups, fixed, opts) {
    opts = opts || {};
    const limit = opts.limit || 40;
    const cap = opts.cap || 20000;
    const excluded = opts.excluded || new Set();
    fixed = fixed || [];
    const pf = opts.prefs || {};
    const noDays = pf.noDays || [];
    const okPref = (s) => (s.meetings || []).every((m) => !noDays.includes(m.day) && (pf.minStart == null || m.start >= pf.minStart) && (pf.maxEnd == null || m.end <= pf.maxEnd));
    const pool = [];
    for (const g of groups) {
      let secs = g.sections.filter((s) => !excluded.has(s.uid));
      if (!opts.allowMismatch && opts.studentDept) secs = secs.filter((s) => restrictionInfo(s, opts.studentDept).status !== 'mismatch');
      const total = secs.length;
      if (!total) return { results: [], total: 0, reason: { type: 'none', group: g } };
      secs = secs.filter(okPref);
      if (!secs.length) return { results: [], total: 0, reason: { type: 'prefs', group: g } };
      secs = secs.filter((s) => !fixed.some((f) => sectionsConflict(s, f)));
      if (!secs.length) return { results: [], total: 0, reason: { type: 'fixed', group: g } };
      pool.push({ key: g.key, name: g.name, sections: secs });
    }
    if (!pool.length) return { results: [], total: 0, reason: { type: 'empty' } };
    pool.sort((a, b) => a.sections.length - b.sections.length);

    const cache = new Map();
    const conflict = (a, b) => {
      const k = a.uid < b.uid ? a.uid + '\u0001' + b.uid : b.uid + '\u0001' + a.uid;
      let v = cache.get(k);
      if (v === undefined) { v = sectionsConflict(a, b); cache.set(k, v); }
      return v;
    };
    const found = [];
    let truncated = false;
    const chosen = [];
    (function dfs(i) {
      if (truncated) return;
      if (i === pool.length) {
        if (found.length >= cap) { truncated = true; return; }
        found.push(chosen.slice());
        return;
      }
      for (const s of pool[i].sections) {
        let ok = true;
        for (const c of chosen) if (conflict(s, c)) { ok = false; break; }
        if (!ok) continue;
        chosen.push(s);
        dfs(i + 1);
        chosen.pop();
        if (truncated) return;
      }
    })(0);

    if (!found.length) {
      let reason = { type: 'combo' };
      for (let i = 0; i < pool.length && reason.type === 'combo'; i++) {
        for (let j = i + 1; j < pool.length; j++) {
          const any = pool[i].sections.some((a) => pool[j].sections.some((b) => !conflict(a, b)));
          if (!any) { reason = { type: 'pair', a: pool[i], b: pool[j] }; break; }
        }
      }
      return { results: [], total: 0, reason };
    }
    const cmp = GEN_SORTS[opts.sort] || GEN_SORTS.days;
    const ranked = found.map((sections) => ({ sections, m: scheduleMetrics(sections.concat(fixed)) })).sort(cmp);
    return { results: ranked.slice(0, limit), total: found.length, truncated };
  }

  /* ============ استيراد «جدول الطالب» من بوابة الجامعة (نص منسوخ) ============ */
  function portalDay(tok) {
    const k = searchKey(tok);
    for (const d of DAYS) if (searchKey(d.name) === k) return d.id;
    if (k === 'الاثنين' || k === 'الإثنين' || k === 'الاتنين') return 1;
    return null;
  }

  /** يحوّل نص جدول الطالب المنسوخ من البوابة إلى سجلات: {day,start,end,crn,code,group,type,name,hours,building,room}. */
  function parsePortalSchedule(text) {
    let toks = String(text == null ? '' : text)
      .split(/[\t\n\r]+/)
      .map((t) => cleanText(t))
      .filter(Boolean);
    // دمج رموز المقرر المقسومة مثل "CENG-" + "1528"
    const merged = [];
    for (let i = 0; i < toks.length; i++) {
      if (/^[A-Za-z]{2,}\s*-$/.test(toks[i]) && /^\d{3,}$/.test(toks[i + 1] || '')) {
        merged.push(toks[i].replace(/\s+/g, '') + toks[i + 1]);
        i++;
      } else merged.push(toks[i]);
    }
    toks = merged;
    const isTime = (t) => /^\d{1,2}:\d{2}(:\d{2})?$/.test(toWesternDigits(t || ''));
    const records = [];
    let day = null;
    let i = 0;
    while (i < toks.length) {
      const t = toks[i];
      const d = portalDay(t);
      if (d != null) { day = d; i++; continue; }
      if (isTime(t) && isTime(toks[i + 1])) {
        const start = parseSingleTime(toWesternDigits(t).slice(0, 5));
        const end = parseSingleTime(toWesternDigits(toks[i + 1]).slice(0, 5));
        let j = i + 2;
        const cells = [];
        while (j < toks.length && portalDay(toks[j]) == null && !(isTime(toks[j]) && isTime(toks[j + 1]))) cells.push(toks[j++]);
        i = j;
        const ci = cells.findIndex((c) => /^[A-Za-z]{2,}-?\d{3,}$/.test(c));
        const crnCell = cells.find((c) => /^\d{4,7}$/.test(toWesternDigits(c)));
        if (day == null || start == null || end == null || end <= start || ci < 0 || !crnCell) continue;
        const rest = cells.slice(ci + 1);
        let k = 0;
        let group = '';
        if (/^\d{1,2}$/.test(toWesternDigits(rest[k] || ''))) group = toWesternDigits(rest[k++]);
        let type = '';
        if (/نظري|عملي|معمل|تمارين/.test(rest[k] || '')) type = rest[k++];
        let name = '';
        if (rest[k] != null && !/^\d+$/.test(toWesternDigits(rest[k]))) name = rest[k++];
        let hours = null;
        if (/^\d{1,2}$/.test(toWesternDigits(rest[k] || ''))) hours = Number(toWesternDigits(rest[k++]));
        const tail = rest.slice(k);
        records.push({
          day, start, end,
          crn: toWesternDigits(crnCell),
          code: cells[ci].toUpperCase(),
          group, type, name, hours,
          building: tail.length > 1 ? tail[0] : '',
          room: tail.length ? tail[tail.length - 1] : '',
        });
        continue;
      }
      i++;
    }
    return records;
  }

  /** يجمع سجلات البوابة حسب CRN في شعب. `lookup(crn, code)` اختياري لاستخدام الشعبة الكاملة من ملف الجامعة. */
  function portalToSections(records, lookup) {
    const map = new Map();
    for (const r of records) {
      const key = r.crn + '|' + r.code;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(r);
    }
    const out = [];
    for (const [key, rows] of map) {
      const f = rows[0];
      const full = lookup && lookup(f.crn, f.code);
      if (full) { out.push(full); continue; }
      const meetings = rows.map((r) => ({ day: r.day, start: r.start, end: r.end, building: r.building, room: r.room, instructor: '' }))
        .sort((a, b) => a.day - b.day || a.start - b.start);
      out.push({
        id: 'p:' + key, uid: 'p:' + key, source: 'portal',
        crn: f.crn, code: f.code, name: f.name || f.code, hours: f.hours,
        group: f.group, college: '', restrictionRaw: '', restrictions: [],
        activity: f.type, link: '', linked: '', capacity: null, enrolled: null,
        instructors: [], meetings,
      });
    }
    return out;
  }

  return {
    DAYS,
    NO_DEPT,
    cleanText,
    searchKey,
    toWesternDigits,
    fmtTime,
    fmtRange,
    parseTimeRanges,
    parseSingleTime,
    meetingsOverlap,
    findConflicts,
    scheduleConflicts,
    selfOverlap,
    groupMeetings,
    parseRestriction,
    restrictionInfo,
    restrictionWarning,
    recordsToSections,
    parsePdfPages,
    parseSheetRows,
    mergeSections,
    buildIndex,
    filterCourses,
    totalHours,
    crnList,
    timeRange,
    buildManualSection,
    parsePortalSchedule,
    portalToSections,
    cmpNatural,
    sectionsConflict,
    scheduleMetrics,
    generateSchedules,
  };
});
