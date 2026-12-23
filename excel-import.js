/* ReleaseTrack — Zero-dependency offline .xlsx / .csv / .tsv parser & template helper */
(() => {
  "use strict";

  const decoder = new TextDecoder("utf-8");

  // --- Excel serial date conversion (1900 epoch, accounting for Excel leap year bug) ---
  function excelSerialToISO(serial) {
    if (!Number.isFinite(serial) || serial < 20000 || serial > 90000) return "";
    // Excel epoch: 1899-12-30 UTC
    const utcMs = Date.UTC(1899, 11, 30) + Math.round(serial) * 86400000;
    const d = new Date(utcMs);
    if (Number.isNaN(d.getTime())) return "";
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, "0");
    const day = String(d.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  // --- Flexible date parser (ISO, DD/MM/YYYY, DD-MMM-YYYY, MM/DD/YYYY, Excel serial) ---
  const MONTHS = {
    jan: 1, january: 1,
    feb: 2, february: 2,
    mar: 3, march: 3,
    apr: 4, april: 4,
    may: 5,
    jun: 6, june: 6,
    jul: 7, july: 7,
    aug: 8, august: 8,
    sep: 9, sept: 9, september: 9,
    oct: 10, october: 10,
    nov: 11, november: 11,
    dec: 12, december: 12,
  };

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function normalizeDateValue(raw) {
    if (raw === null || raw === undefined) return "";
    const str = String(raw).trim();
    if (!str) return "";

    // Pure numeric Excel serial date
    if (/^\d{5}(\.\d+)?$/.test(str)) {
      const iso = excelSerialToISO(Number(str));
      if (iso) return iso;
    }

    // YYYY-MM-DD or YYYY/MM/DD (with optional time)
    let m = str.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
    if (m) {
      return `${m[1]}-${pad2(m[2])}-${pad2(m[3])}`;
    }

    // DD-MMM-YYYY or DD MMM YYYY or DD-MMM-YY
    m = str.match(/^(\d{1,2})[\s\-/]+([A-Za-z]{3,9})[\s\-/,]+(\d{2,4})/);
    if (m) {
      const mon = MONTHS[m[2].toLowerCase()];
      if (mon) {
        let yr = Number(m[3]);
        if (yr < 100) yr += 2000;
        return `${yr}-${pad2(mon)}-${pad2(m[1])}`;
      }
    }

    // MMM DD, YYYY
    m = str.match(/^([A-Za-z]{3,9})[\s\-]+(\d{1,2}),?[\s\-]+(\d{2,4})/);
    if (m) {
      const mon = MONTHS[m[1].toLowerCase()];
      if (mon) {
        let yr = Number(m[3]);
        if (yr < 100) yr += 2000;
        return `${yr}-${pad2(mon)}-${pad2(m[2])}`;
      }
    }

    // DD/MM/YYYY or DD-MM-YYYY (defaults to DMY if first > 12 or ambiguous, standard in release sheets)
    m = str.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
    if (m) {
      let a = Number(m[1]);
      let b = Number(m[2]);
      let yr = Number(m[3]);
      if (yr < 100) yr += 2000;
      let day = a;
      let month = b;
      if (b > 12 && a <= 12) {
        month = a;
        day = b;
      }
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        return `${yr}-${pad2(month)}-${pad2(day)}`;
      }
    }

    // Native Date fallback
    const parsed = new Date(str);
    if (!Number.isNaN(parsed.getTime()) && parsed.getFullYear() >= 2000 && parsed.getFullYear() <= 2100) {
      return `${parsed.getFullYear()}-${pad2(parsed.getMonth() + 1)}-${pad2(parsed.getDate())}`;
    }

    return "";
  }

  // --- RFC-4180 CSV / TSV parser ---
  function parseDelimitedText(text, delimiter = ",") {
    const clean = text.replace(/^\uFEFF/, "");
    const rows = [];
    let row = [];
    let cell = "";
    let inQuotes = false;

    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      const next = clean[i + 1];

      if (inQuotes) {
        if (ch === '"' && next === '"') {
          cell += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          cell += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === delimiter) {
          row.push(cell.trim());
          cell = "";
        } else if (ch === "\r" && next === "\n") {
          row.push(cell.trim());
          rows.push(row);
          row = [];
          cell = "";
          i++;
        } else if (ch === "\n" || ch === "\r") {
          row.push(cell.trim());
          rows.push(row);
          row = [];
          cell = "";
        } else {
          cell += ch;
        }
      }
    }
    if (cell.length > 0 || row.length > 0) {
      row.push(cell.trim());
      rows.push(row);
    }

    return rows.filter((r) => r.some((v) => String(v).trim() !== ""));
  }

  // --- ZIP reader for .xlsx using native DecompressionStream('deflate-raw') ---
  function readU16(view, offset) {
    return view.getUint16(offset, true);
  }
  function readU32(view, offset) {
    return view.getUint32(offset, true);
  }

  async function inflateRaw(compressedBytes) {
    if (typeof DecompressionStream === "undefined") {
      throw new Error(
        "Your browser does not support built-in ZIP decompression for .xlsx files. Please save the sheet as .csv and try again."
      );
    }
    const ds = new DecompressionStream("deflate-raw");
    const writer = ds.writable.getWriter();
    writer.write(compressedBytes);
    writer.close();
    const response = new Response(ds.readable);
    const buffer = await response.arrayBuffer();
    return new Uint8Array(buffer);
  }

  async function unzipEntries(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    const view = new DataView(arrayBuffer);

    // Locate End of Central Directory (EOCD) signature 0x06054b50
    let eocdOffset = -1;
    const minOffset = Math.max(0, bytes.length - 65558);
    for (let i = bytes.length - 22; i >= minOffset; i--) {
      if (readU32(view, i) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset === -1) {
      throw new Error("This file is not a valid .xlsx Excel workbook.");
    }

    const totalEntries = readU16(view, eocdOffset + 10);
    const cdOffset = readU32(view, eocdOffset + 16);

    const files = new Map();
    let ptr = cdOffset;

    for (let i = 0; i < totalEntries; i++) {
      if (readU32(view, ptr) !== 0x02014b50) break;
      const compressionMethod = readU16(view, ptr + 10);
      const compressedSize = readU32(view, ptr + 20);
      const fileNameLen = readU16(view, ptr + 28);
      const extraLen = readU16(view, ptr + 30);
      const commentLen = readU16(view, ptr + 32);
      const localHeaderOffset = readU32(view, ptr + 42);
      const nameBytes = bytes.subarray(ptr + 46, ptr + 46 + fileNameLen);
      const entryName = decoder.decode(nameBytes).replace(/\\/g, "/");

      ptr += 46 + fileNameLen + extraLen + commentLen;

      if (entryName.endsWith("/")) continue;

      const lhNameLen = readU16(view, localHeaderOffset + 26);
      const lhExtraLen = readU16(view, localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
      const rawData = bytes.subarray(dataStart, dataStart + compressedSize);

      files.set(entryName, {
        compressionMethod,
        rawData,
        async text() {
          if (compressionMethod === 0) return decoder.decode(rawData);
          if (compressionMethod === 8) {
            const inflated = await inflateRaw(rawData);
            return decoder.decode(inflated);
          }
          throw new Error(`Unsupported Excel compression method (${compressionMethod}). Please save as .csv.`);
        },
      });
    }

    return files;
  }

  function parseXML(xmlText) {
    const parser = new DOMParser();
    return parser.parseFromString(xmlText, "application/xml");
  }

  function colLettersToIndex(ref) {
    const m = String(ref || "").match(/^([A-Z]+)/i);
    if (!m) return -1;
    const letters = m[1].toUpperCase();
    let idx = 0;
    for (let i = 0; i < letters.length; i++) {
      idx = idx * 26 + (letters.charCodeAt(i) - 64);
    }
    return idx - 1;
  }

  function getElementsByLocalName(parent, localName) {
    return Array.from(parent.getElementsByTagName("*")).filter(
      (node) => node.localName === localName
    );
  }

  function parseSharedStrings(xmlText) {
    if (!xmlText) return [];
    const doc = parseXML(xmlText);
    const items = getElementsByLocalName(doc, "si");
    return items.map((si) => {
      const texts = getElementsByLocalName(si, "t");
      return texts.map((t) => t.textContent || "").join("");
    });
  }

  function parseDateStyleIndices(stylesXml) {
    const dateStyles = new Set();
    if (!stylesXml) return dateStyles;

    // Built-in Excel date/time numFmtIds
    const builtInDateIds = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 30, 36, 45, 46, 47]);
    const doc = parseXML(stylesXml);
    const customDateFmtIds = new Set();

    getElementsByLocalName(doc, "numFmt").forEach((nf) => {
      const id = Number(nf.getAttribute("numFmtId"));
      const code = (nf.getAttribute("formatCode") || "").toLowerCase();
      // Strip quoted literals and brackets before testing for date tokens
      const stripped = code.replace(/"[^"]*"/g, "").replace(/\[[^\]]*\]/g, "");
      if (/[ymd]/.test(stripped) && !/^0+$/.test(stripped.trim())) {
        customDateFmtIds.add(id);
      }
    });

    const cellXfs = getElementsByLocalName(doc, "cellXfs")[0];
    if (cellXfs) {
      const xfs = Array.from(cellXfs.children).filter((n) => n.localName === "xf");
      xfs.forEach((xf, idx) => {
        const fmtId = Number(xf.getAttribute("numFmtId") || "0");
        if (builtInDateIds.has(fmtId) || customDateFmtIds.has(fmtId)) {
          dateStyles.add(idx);
        }
      });
    }
    return dateStyles;
  }

  function parseWorksheet(xmlText, sharedStrings, dateStyles) {
    const doc = parseXML(xmlText);
    const rowNodes = getElementsByLocalName(doc, "row");
    const rows = [];

    for (const rowNode of rowNodes) {
      const cells = Array.from(rowNode.children).filter((n) => n.localName === "c");
      const values = [];
      let nextCol = 0;

      for (const c of cells) {
        const ref = c.getAttribute("r");
        const colIdx = ref ? colLettersToIndex(ref) : nextCol;
        const type = c.getAttribute("t") || "";
        const styleIdx = Number(c.getAttribute("s") || "-1");
        let val = "";

        if (type === "inlineStr") {
          val = getElementsByLocalName(c, "t")
            .map((t) => t.textContent || "")
            .join("");
        } else {
          const vNode = getElementsByLocalName(c, "v")[0];
          const rawV = vNode ? vNode.textContent || "" : "";
          if (type === "s") {
            const sIdx = Number(rawV);
            val = Number.isFinite(sIdx) && sharedStrings[sIdx] !== undefined ? sharedStrings[sIdx] : rawV;
          } else if (type === "b") {
            val = rawV === "1" ? "TRUE" : "FALSE";
          } else if (type === "str" || type === "e") {
            val = rawV;
          } else if (rawV && dateStyles.has(styleIdx) && /^-?\d+(\.\d+)?$/.test(rawV)) {
            val = excelSerialToISO(Number(rawV)) || rawV;
          } else {
            val = rawV;
          }
        }

        if (colIdx >= 0) {
          values[colIdx] = String(val).trim();
          nextCol = colIdx + 1;
        }
      }

      for (let i = 0; i < values.length; i++) {
        if (values[i] === undefined) values[i] = "";
      }

      if (values.some((v) => v !== "")) {
        rows.push(values);
      }
    }

    // Normalize row lengths to max column count
    const maxCols = rows.reduce((max, r) => Math.max(max, r.length), 0);
    return rows.map((r) => {
      const padded = r.slice();
      while (padded.length < maxCols) padded.push("");
      return padded;
    });
  }

  async function parseXLSX(arrayBuffer) {
    const entries = await unzipEntries(arrayBuffer);

    const sharedStringsEntry = entries.get("xl/sharedStrings.xml");
    const sharedStrings = sharedStringsEntry
      ? parseSharedStrings(await sharedStringsEntry.text())
      : [];

    const stylesEntry = entries.get("xl/styles.xml");
    const dateStyles = stylesEntry
      ? parseDateStyleIndices(await stylesEntry.text())
      : new Set();

    const workbookEntry = entries.get("xl/workbook.xml");
    const relsEntry = entries.get("xl/_rels/workbook.xml.rels");
    const sheets = [];

    if (workbookEntry && relsEntry) {
      const wbDoc = parseXML(await workbookEntry.text());
      const relsDoc = parseXML(await relsEntry.text());

      const relMap = new Map();
      getElementsByLocalName(relsDoc, "Relationship").forEach((rel) => {
        const id = rel.getAttribute("Id");
        let target = rel.getAttribute("Target") || "";
        target = target.replace(/^\/+/, "");
        if (!target.startsWith("xl/")) target = `xl/${target}`;
        relMap.set(id, target);
      });

      const sheetNodes = getElementsByLocalName(wbDoc, "sheet");
      for (const sn of sheetNodes) {
        const name = sn.getAttribute("name") || `Sheet ${sheets.length + 1}`;
        const rId =
          sn.getAttribute("r:id") ||
          sn.getAttributeNS(
            "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
            "id"
          );
        const targetPath = relMap.get(rId);
        const sheetEntry = targetPath ? entries.get(targetPath) : null;
        if (sheetEntry) {
          const rows = parseWorksheet(await sheetEntry.text(), sharedStrings, dateStyles);
          if (rows.length) sheets.push({ name, rows });
        }
      }
    }

    // Fallback if workbook relationships were non-standard
    if (sheets.length === 0) {
      const sheetPaths = Array.from(entries.keys())
        .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
        .sort();
      for (let i = 0; i < sheetPaths.length; i++) {
        const rows = parseWorksheet(
          await entries.get(sheetPaths[i]).text(),
          sharedStrings,
          dateStyles
        );
        if (rows.length) sheets.push({ name: `Sheet ${i + 1}`, rows });
      }
    }

    if (sheets.length === 0) {
      throw new Error("No data rows found in this Excel workbook.");
    }

    return sheets;
  }

  // --- Public file reader ---
  async function parseSpreadsheetFile(file) {
    const name = (file.name || "").toLowerCase();
    if (name.endsWith(".xls") && !name.endsWith(".xlsx")) {
      throw new Error(
        "Legacy .xls format is not supported offline. Please save it as .xlsx or .csv in Excel and upload again."
      );
    }
    if (name.endsWith(".csv")) {
      const text = await file.text();
      const rows = parseDelimitedText(text, ",");
      if (!rows.length) throw new Error("No rows found in this CSV file.");
      return [{ name: file.name.replace(/\.csv$/i, ""), rows }];
    }
    if (name.endsWith(".tsv")) {
      const text = await file.text();
      const rows = parseDelimitedText(text, "\t");
      if (!rows.length) throw new Error("No rows found in this TSV file.");
      return [{ name: file.name.replace(/\.tsv$/i, ""), rows }];
    }
    if (name.endsWith(".xlsx")) {
      const buf = await file.arrayBuffer();
      return parseXLSX(buf);
    }
    throw new Error("Please upload an .xlsx Excel workbook or .csv file.");
  }

  // --- Header auto-detection for release tracking sheets ---
  const HEADER_RULES = [
    { field: "refId", patterns: [/^id$/i, /ticket/i, /ref/i, /cr\s*#?$/i, /bug\s*id/i, /issue\s*id/i, /jira/i, /key$/i] },
    { field: "title", patterns: [/title/i, /summary/i, /feature/i, /description/i, /item/i, /task/i, /name/i, /change\s*request/i, /blocker/i, /bug/i, /activity/i, /milestone/i] },
    { field: "type", patterns: [/^type$/i, /category/i, /issue\s*type/i, /kind/i, /work\s*type/i] },
    { field: "env", patterns: [/^env$/i, /environment/i, /stage/i, /phase/i] },
    { field: "version", patterns: [/version/i, /release/i, /build/i, /sprint/i, /tag/i] },
    { field: "status", patterns: [/status/i, /state/i, /progress/i, /rag/i] },
    { field: "priority", patterns: [/priority/i, /severity/i, /impact/i, /criticality/i] },
    { field: "owner", patterns: [/owner/i, /assignee/i, /assigned/i, /dev/i, /qa/i, /responsible/i, /lead/i, /pic/i] },
    { field: "uatDate", patterns: [/uat.*date/i, /uat.*target/i, /uat.*start/i, /uat.*eta/i, /uat.*timeline/i, /^uat$/i] },
    { field: "preprodDate", patterns: [/pre[\s-]*prod.*date/i, /pre[\s-]*prod.*target/i, /pre[\s-]*prod.*eta/i, /pre[\s-]*prod.*timeline/i, /staging.*date/i, /^pre[\s-]*prod$/i] },
    { field: "prodDate", patterns: [/prod.*date/i, /prod.*target/i, /go[\s-]*live/i, /release.*date/i, /launch.*date/i, /^prod$/i] },
    { field: "startDate", patterns: [/start/i, /from/i, /kickoff/i, /raised/i, /begin/i] },
    { field: "targetDate", patterns: [/target/i, /due/i, /end\s*date/i, /eta/i, /deadline/i, /timeline/i, /completion/i, /^date$/i] },
    { field: "notes", patterns: [/notes?/i, /remarks?/i, /comment/i, /detail/i, /update/i] },
  ];

  function detectHeaderMapping(headers) {
    const mapping = {};
    const usedCols = new Set();

    HEADER_RULES.forEach(({ field, patterns }) => {
      for (const pattern of patterns) {
        const idx = headers.findIndex((h, i) => !usedCols.has(i) && pattern.test(String(h || "").trim()));
        if (idx !== -1) {
          mapping[field] = idx;
          usedCols.add(idx);
          break;
        }
      }
    });

    // Ensure title falls back to first unused text column if still missing
    if (mapping.title === undefined && headers.length > 0) {
      const fallback = headers.findIndex((_, i) => !usedCols.has(i));
      if (fallback !== -1) mapping.title = fallback;
    }

    return mapping;
  }

  function normalizeEnv(val) {
    const s = String(val || "").toLowerCase().trim();
    if (/pre[\s-]*prod|staging|stg|ppd|ppe/.test(s)) return "preprod";
    if (/prod|live|production/.test(s)) return "prod";
    if (/uat|sit|qa|test/.test(s)) return "uat";
    return "uat";
  }

  function normalizeType(val, titleHint = "") {
    const s = `${val || ""}`.toLowerCase().trim();
    if (/blocker|show\s*stopper|critical\s*issue|impediment/.test(s)) return "blocker";
    if (/bug|defect|issue|fix/.test(s)) return "bug";
    if (/cr|change\s*request|enhancement|rfc/.test(s)) return "cr";
    if (/feat|feature|story|release|module/.test(s)) return "feature";
    // Infer from title if type column is blank
    const t = String(titleHint || "").toLowerCase();
    if (/^blk|blocker|blocked by/.test(t)) return "blocker";
    if (/^bug|^def-|defect|crash|error|fix /.test(t)) return "bug";
    if (/^cr[- ]?\d|change request/.test(t)) return "cr";
    return "feature";
  }

  function normalizePriority(val) {
    const s = String(val || "").toLowerCase().trim();
    if (/p0|p1|crit|sev[\s-]*1|show\s*stopper|urgent|high/.test(s)) return "high";
    if (/p2|med|mod|sev[\s-]*2|normal/.test(s)) return "medium";
    if (/p3|p4|low|minor|sev[\s-]*3/.test(s)) return "low";
    return "medium";
  }

  function normalizeStatus(val) {
    const s = String(val || "").toLowerCase().trim();
    if (/block|stuck|hold/.test(s)) return "blocked";
    if (/deploy|live|released|prod/.test(s)) return "deployed";
    if (/done|closed|complete|resolved|fixed|verified|signed\s*off|pass/.test(s)) return "done";
    if (/ready|approved|uat\s*ready|qa\s*ready/.test(s)) return "ready";
    if (/defer|drop|cancel|postpone/.test(s)) return "deferred";
    if (/progress|wip|dev|testing|review|active|ongoing/.test(s)) return "in_progress";
    return "open";
  }

  function buildCSVTemplate() {
    const rows = [
      ["ID", "Title", "Type", "Environment", "Version", "Status", "Priority", "Owner", "Start Date", "Target Date", "UAT Date", "Preprod Date", "Prod Date", "Notes"],
      ["BLK-21", "SSO callback failing on UAT domain", "Blocker", "UAT", "v2.4.0", "Blocked", "High", "Riya", "2026-12-20", "2026-12-25", "2026-12-18", "2026-12-28", "2027-01-05", "Waiting on IdP redirect URL whitelist"],
      ["BUG-305", "Summary totals round differently on export", "Bug", "Preprod", "v2.4.0", "In Progress", "Medium", "Arjun", "2026-12-22", "2026-12-27", "2026-12-18", "2026-12-28", "2027-01-05", "Reproduced on Safari & Chrome"],
      ["FEAT-50", "Role-based approval workflow", "Feature", "UAT", "v2.4.0", "Ready", "High", "Meera", "2026-12-15", "2026-12-26", "2026-12-18", "2026-12-28", "2027-01-05", "QA sign-off in progress"],
      ["CR-112", "Add GST breakdown column to invoice PDF", "CR", "Preprod", "v2.5.0", "Open", "Medium", "Karan", "2026-12-29", "2027-01-12", "2027-01-12", "2027-01-22", "2027-01-30", "Approved by finance team"],
    ];
    return rows
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(","))
      .join("\r\n");
  }

  window.ReleaseExcel = {
    parseSpreadsheetFile,
    detectHeaderMapping,
    normalizeDateValue,
    normalizeEnv,
    normalizeType,
    normalizePriority,
    normalizeStatus,
    buildCSVTemplate,
  };
})();
