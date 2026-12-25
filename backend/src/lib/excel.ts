import ExcelJS from "exceljs";
import type { Response } from "express";

export type Column = { header: string; key: string; width?: number };
export type Sheet = { name: string; columns: Column[]; rows: Array<Record<string, unknown>> };

/** Sends an .xlsx download with a bold, frozen header row on every sheet. */
export async function sendWorkbook(res: Response, filename: string, sheets: Sheet[]) {
  const wb = new ExcelJS.Workbook();
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name, { views: [{ state: "frozen", ySplit: 1 }] });
    ws.columns = s.columns.map((c) => ({ ...c, width: c.width ?? 14 }));
    ws.getRow(1).font = { bold: true };
    ws.addRows(s.rows);
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: s.columns.length } };
  }
  const safe = filename.replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "export";
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="${safe}.xlsx"`);
  res.end(Buffer.from(await wb.xlsx.writeBuffer()));
}

/** Excel has no time zones: show times as the college reads them. */
export const localTime = (d: Date | null | undefined) =>
  d ? d.toLocaleString("en-IN", { timeZone: process.env.TZ || "Asia/Kolkata", dateStyle: "medium", timeStyle: "medium" }) : "";
