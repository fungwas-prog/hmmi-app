/** Reads the church Sheet, downloaded as Excel, into { TAB: [ { header: value } ] }. */
import ExcelJS from 'exceljs';

function cell(v) {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    if ('result' in v) return cell(v.result);
    if ('richText' in v) return v.richText.map((t) => t.text).join('');
    if ('text' in v) return v.text;
    if ('hyperlink' in v) return v.hyperlink;
  }
  return v;
}

export async function readSheet(file) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const sheet = {};
  wb.eachSheet((ws) => {
    const header = [];
    const rows = [];
    ws.eachRow({ includeEmpty: false }, (row, n) => {
      const values = row.values.slice(1).map(cell);
      if (n === 1) return values.forEach((h, i) => (header[i] = String(h ?? '').trim()));
      if (!values.some((v) => v !== null && v !== '')) return;
      const o = {};
      header.forEach((h, i) => h && (o[h] = values[i] ?? null));
      rows.push(o);
    });
    sheet[ws.name] = rows;
  });
  return sheet;
}
