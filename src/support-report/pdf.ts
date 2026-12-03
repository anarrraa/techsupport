import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { isResolved, RESOLVED_LATER, ticketHours, type ClientConfig, type Party, type Period, type Row, type SectionKey, type SupportReport } from './support-report.ts';

// Helvetica has no Cyrillic; Noto Sans (OFL, assets/fonts/OFL.txt) is embedded instead.
const FONT = fileURLToPath(new URL('../../assets/fonts/NotoSans-Regular.ttf', import.meta.url));
const BOLD = fileURLToPath(new URL('../../assets/fonts/NotoSans-Bold.ttf', import.meta.url));
const LOGO = fileURLToPath(new URL('../../assets/zerotech-logo.png', import.meta.url));
const MARGIN = 50;
// The samples' Office chart colors.
const PALETTE = ['#4472c4', '#ed7d31', '#a5a5a5', '#ffc000', '#5b9bd5', '#70ad47', '#264478', '#9e480e'];
const INK = '#1f2937';
const MUTED = '#6b7280';
const LINE = '#9ca3af';
const GRID = '#e5e7eb';
const TINT = '#eef2fa';

type Doc = PDFKit.PDFDocument;
type Column = { header: string; width: number; align?: 'left' | 'right' | 'center' };

const pad = (n: number) => String(n).padStart(2, '0');
// Dates hold wall-clock time in their UTC fields (see support-report.ts).
const when = (v: unknown) => (v instanceof Date ? `${v.getUTCFullYear()}.${pad(v.getUTCMonth() + 1)}.${pad(v.getUTCDate())} ${pad(v.getUTCHours())}:${pad(v.getUTCMinutes())}` : '');
const money = (n: number) => Math.round(n).toLocaleString('en-US');
const text = (v: unknown) => (v === null || v === undefined ? '' : String(v));

function lastDay(month: string): number {
	const [y, m] = month.split('-').map(Number);
	return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function periodRange({ from, to }: Period): string {
	const [fy, fm] = from.split('-').map(Number);
	const [ty, tm] = to.split('-').map(Number);
	return `${fy} оны ${fm} сарын 1 - ${ty} оны ${tm} сарын ${lastDay(to)}`;
}

function lead({ from, to }: Period): string {
	const m = (p: string) => Number(p.slice(5));
	return from === to ? `${m(from)}-р сард` : `${m(from)}–${m(to)}-р саруудад`;
}

function ensureSpace(doc: Doc, height: number): void {
	if (doc.y + height > doc.page.height - MARGIN) doc.addPage();
}

function heading(doc: Doc, n: number, title: string): void {
	ensureSpace(doc, 150); // keep a heading with its first chart or table rows
	doc.moveDown(0.8).font(BOLD).fontSize(12).fillColor('black').text(`${n}. ${title}`, MARGIN);
	doc.moveDown(0.3).font(FONT).fontSize(10);
}

function bullet(doc: Doc, line: string): void {
	doc.font(FONT).fontSize(10).fillColor('black').text(`-  ${line}`, MARGIN + 10, doc.y, { width: doc.page.width - 2 * MARGIN - 10 });
	doc.moveDown(0.3);
}

function table(doc: Doc, columns: Column[], rows: string[][], boldLast = false, fontSize = 8): void {
	const rowHeight = (cells: string[], font: string) => {
		doc.font(font).fontSize(fontSize);
		return Math.max(...cells.map((c, i) => doc.heightOfString(c || ' ', { width: columns[i].width - 6 }))) + 6;
	};
	const draw = (cells: string[], font: string, fill?: string) => {
		const h = rowHeight(cells, font);
		let x = MARGIN;
		const y = doc.y;
		cells.forEach((cell, i) => {
			const w = columns[i].width;
			if (fill) doc.rect(x, y, w, h).fill(fill);
			doc.rect(x, y, w, h).lineWidth(0.5).stroke(LINE);
			doc.fillColor('black').font(font).fontSize(fontSize).text(cell, x + 3, y + 3, { width: w - 6, align: columns[i].align ?? 'left' });
			x += w;
		});
		doc.x = MARGIN;
		doc.y = y + h;
	};
	const header = columns.map((c) => c.header);
	ensureSpace(doc, rowHeight(header, BOLD) + 20);
	draw(header, BOLD, '#e5e7eb');
	rows.forEach((cells, i) => {
		const font = boldLast && i === rows.length - 1 ? BOLD : FONT;
		if (doc.y + rowHeight(cells, font) > doc.page.height - MARGIN) {
			doc.addPage();
			draw(header, BOLD, '#e5e7eb');
		}
		draw(cells, font);
	});
	doc.moveDown(0.5);
}

type Area = { x: number; y: number; w: number; h: number };
type Entries = [string, number][];
/** `trend` and `split` keep key order: days/months, and resolved-before-open so the colors stay put. */
type Chart = { title: string; kind: 'bars' | 'columns' | 'donut' | 'split' | 'trend'; data: Record<string, number> };

const fmt = (n: number) => String(Math.round(n * 10) / 10);

function bars(doc: Doc, a: Area, entries: Entries): void {
	const shown = fit(entries, Math.floor(a.h / 11));
	const rowH = Math.min(18, a.h / shown.length);
	const labelW = a.w * 0.4;
	const max = Math.max(...shown.map(([, v]) => v), 1);
	shown.forEach(([label, value], i) => {
		const y = a.y + i * rowH;
		const w = Math.max((value / max) * (a.w - labelW - 26), 1);
		doc.font(FONT).fontSize(7.5).fillColor(INK).text(label, a.x, y + (rowH - 9) / 2, { width: labelW - 6, height: 10, align: 'right', ellipsis: true });
		doc.rect(a.x + labelW, y + rowH * 0.15, w, rowH * 0.7).fill(PALETTE[i % PALETTE.length]);
		doc.fillColor(INK).text(fmt(value), a.x + labelW + w + 3, y + (rowH - 9) / 2, { lineBreak: false });
	});
}

function columns(doc: Doc, a: Area, entries: Entries, labelEvery = 1): void {
	const labelH = labelEvery > 1 ? 10 : 20;
	const plotH = a.h - labelH - 10;
	const max = Math.max(...entries.map(([, v]) => v), 1);
	const slot = a.w / entries.length;
	const baseY = a.y + 10 + plotH;
	for (const t of [0.5, 1]) doc.moveTo(a.x, baseY - plotH * t).lineTo(a.x + a.w, baseY - plotH * t).lineWidth(0.3).stroke(GRID);
	entries.forEach(([label, value], i) => {
		const h = (value / max) * plotH;
		const x = a.x + i * slot;
		const w = Math.min(slot * 0.65, 40);
		if (value) doc.rect(x + (slot - w) / 2, baseY - h, w, h).fill(PALETTE[0]);
		if (value && slot > 9) doc.font(FONT).fontSize(6.5).fillColor(INK).text(fmt(value), x, baseY - h - 9, { width: slot, align: 'center', lineBreak: false });
		if (i % labelEvery === 0) doc.font(FONT).fontSize(labelEvery > 1 ? 6.5 : 7).fillColor(MUTED).text(label, x - 2, baseY + 3, { width: slot + 4, align: 'center', height: labelH, ellipsis: true });
	});
	doc.moveTo(a.x, baseY).lineTo(a.x + a.w, baseY).lineWidth(0.5).stroke(LINE);
}

/** At most `max` rows: the smallest categories (entries come sorted) merge into one "+N бусад" row, so nothing goes uncounted. */
export function fit(entries: Entries, max: number): Entries {
	if (entries.length <= max) return entries;
	const rest = entries.slice(max - 1);
	return [...entries.slice(0, max - 1), [`+${rest.length} бусад`, rest.reduce((s, [, v]) => s + v, 0)]];
}

function donut(doc: Doc, a: Area, all: Entries): void {
	// Slices and legend rows stay one-to-one.
	const entries = fit(all, Math.floor(a.h / 11));
	const total = entries.reduce((s, [, v]) => s + v, 0);
	if (!total) return;
	const r = Math.min(a.h / 2, a.w * 0.17);
	const ri = r * 0.58;
	const cx = a.x + r + 4;
	const cy = a.y + a.h / 2;
	const at = (radius: number, angle: number) => `${cx + radius * Math.cos(angle)} ${cy + radius * Math.sin(angle)}`;
	const arc = (a0: number, a1: number, color: string) => {
		const large = a1 - a0 > Math.PI ? 1 : 0;
		doc.path(`M ${at(r, a0)} A ${r} ${r} 0 ${large} 1 ${at(r, a1)} L ${at(ri, a1)} A ${ri} ${ri} 0 ${large} 0 ${at(ri, a0)} Z`)
			.lineWidth(0.8).fillAndStroke(color, 'white');
	};
	let angle = -Math.PI / 2;
	entries.forEach(([, value], i) => {
		const sweep = (value / total) * 2 * Math.PI;
		const color = PALETTE[i % PALETTE.length];
		// An SVG arc can't draw a full circle, so a 100% slice goes in two halves.
		if (sweep > Math.PI) { arc(angle, angle + Math.PI, color); arc(angle + Math.PI, angle + sweep, color); }
		else arc(angle, angle + sweep, color);
		angle += sweep;
	});
	doc.font(BOLD).fontSize(13).fillColor(INK).text(fmt(total), cx - ri, cy - 9, { width: 2 * ri, align: 'center', lineBreak: false });
	const legendX = cx + r + 14;
	const lineH = Math.min(13, a.h / entries.length);
	const top = cy - (entries.length * lineH) / 2;
	entries.forEach(([label, value], i) => {
		const y = top + i * lineH;
		doc.rect(legendX, y + 2, 7, 7).fill(PALETTE[i % PALETTE.length]);
		doc.font(FONT).fontSize(7.5).fillColor(INK).text(`${label}  ${fmt(value)} (${Math.round((value / total) * 100)}%)`, legendX + 11, y + 1, { width: a.x + a.w - legendX - 11, height: 10, ellipsis: true });
	});
}

/** One row of bordered chart panels, side by side; charts without data are left out. */
function chartRow(doc: Doc, charts: Chart[], height = 165): void {
	const shown = charts.filter((c) => Object.values(c.data).some((v) => v > 0));
	if (!shown.length) return;
	ensureSpace(doc, height + 10);
	const gap = 10;
	const usable = doc.page.width - 2 * MARGIN;
	const w = (usable - gap * (shown.length - 1)) / shown.length;
	const y = doc.y + 4;
	shown.forEach((c, i) => {
		const x = MARGIN + i * (w + gap);
		doc.roundedRect(x, y, w, height, 4).lineWidth(0.5).stroke(LINE);
		doc.font(BOLD).fontSize(9).fillColor(INK).text(c.title, x, y + 8, { width: w, align: 'center', lineBreak: false });
		const area = { x: x + 10, y: y + 26, w: w - 20, h: height - 34 };
		const entries = Object.entries(c.data);
		const sorted = entries.filter(([, v]) => v > 0).sort(([, p], [, q]) => q - p);
		if (c.kind === 'bars') bars(doc, area, sorted);
		else if (c.kind === 'donut') donut(doc, area, sorted);
		else if (c.kind === 'split') donut(doc, area, entries.filter(([, v]) => v > 0));
		else if (c.kind === 'columns') columns(doc, area, sorted);
		else columns(doc, area, entries, Math.ceil(entries.length / 16));
	});
	doc.x = MARGIN;
	doc.y = y + height + 10;
}

function kpis(doc: Doc, items: [label: string, value: string][]): void {
	const gap = 8;
	const usable = doc.page.width - 2 * MARGIN;
	const w = (usable - gap * (items.length - 1)) / items.length;
	const y = doc.y + 6;
	items.forEach(([label, value], i) => {
		const x = MARGIN + i * (w + gap);
		doc.roundedRect(x, y, w, 48, 4).fill(TINT);
		doc.font(BOLD).fontSize(16).fillColor(PALETTE[0]).text(value, x, y + 8, { width: w, align: 'center', lineBreak: false });
		doc.font(FONT).fontSize(7.5).fillColor(MUTED).text(label, x, y + 31, { width: w, align: 'center', lineBreak: false });
	});
	doc.x = MARGIN;
	doc.y = y + 56;
}

const sumBy = (rows: Row[], key: (r: Row) => string, value: (r: Row) => number = () => 1) =>
	rows.reduce<Record<string, number>>((acc, r) => ({ ...acc, [key(r)]: (acc[key(r)] ?? 0) + value(r) }), {});

function counted(data: Record<string, number>): string {
	return Object.entries(data).sort(([, a], [, b]) => b - a).map(([k, v]) => `${v} ${k}`).join(', ');
}

function signature(doc: Doc, x: number, y: number, caption: string, party: Party = {}): void {
	const width = (doc.page.width - 2 * MARGIN) / 2 - 10;
	doc.font(BOLD).fontSize(10).text(caption, x, y, { width });
	doc.font(FONT);
	for (const line of [
		`${party.organization ?? ''}-ийг төлөөлж`, `Нэр: ${party.name ?? ''}`, `Албан тушаал: ${party.title ?? ''}`,
		`Утас: ${party.phone ?? ''}`, 'Гарын үсэг:',
	]) doc.text(line, x, doc.y + 4, { width });
}

export async function renderSupportReportPdf(report: SupportReport, config: ClientConfig, period: Period, generatedAt: Date): Promise<Buffer> {
	const doc = new PDFDocument({
		size: 'A4', margin: MARGIN, bufferPages: true,
		info: { Title: `Дэмжлэг үйлчилгээний тайлан — ${report.group}`, CreationDate: generatedAt, ModDate: generatedAt },
	});
	const chunks: Buffer[] = [];
	doc.on('data', (chunk: Buffer) => chunks.push(chunk));
	const done = new Promise<Buffer>((resolve, reject) => {
		doc.on('end', () => resolve(Buffer.concat(chunks)));
		doc.on('error', reject);
	});

	const group = config.groups.find((g) => g.name === report.group);
	const priority = (p: unknown) => config.priorityLabels?.[text(p)] ?? text(p);
	const when_ = lead(period);
	const usable = doc.page.width - 2 * MARGIN;
	const ticketColumns = (extra: Column[] = []): Column[] => {
		const fixed: Column[] = [
			{ header: 'Ticket', width: 50 }, { header: 'Систем', width: 62 }, { header: 'Түвшин', width: 45 },
			{ header: 'Статус', width: 48 }, { header: 'Үүсгэсэн', width: 68 }, { header: 'Шийдвэрлэсэн', width: 68 }, ...extra,
		];
		const rest = usable - fixed.reduce((s, c) => s + c.width, 0);
		return [fixed[0], { header: 'Гарчиг', width: rest }, ...fixed.slice(1)];
	};
	const later = (r: Row) => r[RESOLVED_LATER];
	const status = (r: Row) => (later(r) instanceof Date ? 'Дараа хаагдсан' : text(r.Status));
	const ticketCells = (r: Row, extra: string[] = []) => [
		text(r['Issue key']), text(r.Summary), text(r.System), priority(r.Priority), status(r), when(r.Created), when(r['Resolved at'] ?? later(r)), ...extra,
	];

	// Title and header block
	doc.font(BOLD).fontSize(16).fillColor(INK).text('Дэмжлэг үйлчилгээний тайлан', MARGIN, MARGIN + 6, { width: usable, align: 'center' });
	doc.moveDown(0.6);
	const scope = group?.scope ?? Object.keys(report.bySystem).join(', ');
	table(doc, [{ header: 'Тайлант хугацаа', width: 150 }, { header: periodRange(period), width: usable - 150 }], [
		['Захиалагч', config.client], ['Гүйцэтгэгч', config.contractor ?? 'Зеро Технологи ХХК'], ['Хамрах хүрээ', scope],
	], false, 9);

	const defectSection = report.sections.defects;
	const hours = (['improvements', 'paid'] as const).reduce((s, k) => s + (report.sections[k]?.hours ?? 0), 0);
	const pct = report.total ? Math.round((report.resolved / report.total) * 100) : 0;
	kpis(doc, [
		['Нийт тикет', String(report.total)], ['Шийдвэрлэсэн', `${pct}%`], ['Нээлттэй', String(report.openTickets.length)],
		...(defectSection ? [['Доголдол', String(defectSection.tickets.length)] as [string, string]] : []),
		...(hours ? [['Хүн цаг', fmt(hours)] as [string, string]] : []),
	]);

	let n = 0;
	const shown = (key: SectionKey) => report.sections[key];

	heading(doc, ++n, 'Нийт тикетийн ерөнхий мэдээлэл');
	const months = Object.entries(report.byMonth).map(([m, c]) => `${Number(m.slice(5))}-р сард ${c}`).join(', ');
	bullet(doc, report.total
		? `${when_} ${report.group} дээр нийт ${report.total} тикет бүртгэгдсэн${Object.keys(report.byMonth).length > 1 ? ` (${months})` : ''}. Төрлөөр нь ${counted(report.byType)} тикет байна.`
		: `${when_} ${report.group} дээр тикет бүртгэгдээгүй.`);
	chartRow(doc, [
		{ title: 'Төрөл', kind: 'bars', data: report.byType },
		...(report.byOrganization ? [{ title: 'Байгууллага', kind: 'donut', data: report.byOrganization } as const] : []),
	]);
	const trend: Record<string, number> = period.from === period.to
		? Object.fromEntries(Array.from({ length: lastDay(period.to) }, (_, i) => [String(i + 1), report.byDay[`${period.to}-${pad(i + 1)}`] ?? 0]))
		: report.byMonth;
	chartRow(doc, [
		{ title: 'Систем', kind: 'columns', data: report.bySystem },
		{ title: period.from === period.to ? 'Өдөр тутмын бүртгэл' : 'Сар бүрийн бүртгэл', kind: 'trend', data: trend },
	]);

	heading(doc, ++n, 'Тикет шийдвэрлэлт');
	if (report.total) {
		bullet(doc, `Нийт ${report.total} тикетийн ${((report.resolved / report.total) * 100).toFixed(1).replace('.', ',')}%-ийг буюу ${report.resolved} тикетийг шийдвэрлэсэн.`);
		const byStatus = sumBy(report.openTickets, status);
		chartRow(doc, [
			{ title: 'Шийдвэрлэлт', kind: 'split', data: { 'Шийдвэрлэсэн': report.resolved, 'Нээлттэй': report.openTickets.length } },
			{ title: 'Нээлттэй — төлөв', kind: 'bars', data: byStatus },
		], 140);
		if (report.openTickets.length) {
			bullet(doc, `Сарын эцэст шийдвэрлэгдээгүй ${report.openTickets.length} тикет байсан (${Object.entries(byStatus).map(([s, c]) => `${s} ${c}`).join(', ')}).`);
			table(doc, ticketColumns(), report.openTickets.map((r) => ticketCells(r)));
		}
	} else bullet(doc, 'Тикет бүртгэгдээгүй.');

	const defects = shown('defects');
	if (defects) {
		heading(doc, ++n, 'Доголдол засварлалтын мэдээлэл');
		if (defects.tickets.length) {
			bullet(doc, `${when_} нийт ${defects.tickets.length} доголдол бүртгэгдсэнээс ${defects.resolved} доголдлыг засварласан. ${defects.open} доголдол шийдвэрлэгдээгүй байна.`);
			const fr = report.firstResponse;
			if (fr) bullet(doc, `Доголдолд анхны хариу өгөх дундаж хугацаа ${fr.averageMinutes} минут (${fr.tickets} тикет)${fr.targetMinutes === null ? '' : `, SLA ≤${fr.targetMinutes} минут — ${fr.averageMinutes <= fr.targetMinutes ? 'хангасан' : 'хангаагүй'}`}.`);
			chartRow(doc, [
				{ title: 'Доголдол — систем', kind: 'donut', data: defects.bySystem },
				{ title: 'Доголдол — түвшин', kind: 'donut', data: Object.fromEntries(Object.entries(defects.byPriority).map(([p, c]) => [priority(p), c])) },
			], 140);
		} else bullet(doc, 'Доголдол бүртгэгдээгүй.');

		heading(doc, ++n, 'Давтан гарсан доголдлын мэдээлэл');
		if (report.repeated === null) bullet(doc, 'Давтан гарсан доголдлын тэмдэглэгээ хийгдээгүй.');
		else if (!report.repeated.length) bullet(doc, 'Давтан гарсан доголдол байхгүй.');
		else {
			bullet(doc, `Ижил төрлийн алдаа давтан гарсан доголдлыг нэгтгэн үзвэл: ${report.repeated.map((g) => `«${g.label}» – ${g.tickets.length} тикет (${g.resolved} шийдвэрлэсэн)`).join('; ')}.`);
			const cols = ticketColumns();
			table(doc, [{ header: 'Давтагдсан алдаа', width: 80 }, { ...cols[0] }, { ...cols[1], width: cols[1].width - 80 }, ...cols.slice(2)],
				report.repeated.flatMap((g) => g.tickets.map((r) => [g.label, ...ticketCells(r)])));
		}
	}

	for (const [key, title, empty] of [
		['improvements', 'Сайжруулалтын мэдээлэл', 'Сайжруулалт бүртгэгдээгүй.'],
		['paid', 'Дараах төлбөрт ажлын мэдээлэл', 'Дараах төлбөрт ажил бүртгэгдээгүй.'],
	] as const) {
		const section = shown(key);
		if (!section) continue;
		heading(doc, ++n, title);
		if (!section.tickets.length) {
			bullet(doc, empty);
			continue;
		}
		bullet(doc, `${when_} нийт ${section.tickets.length} тикет бүртгэгдсэнээс ${section.resolved} нь шийдвэрлэгдсэн, ${section.open} нь нээлттэй байна.${section.hours ? ` Нийт ${section.hours} хүн цагийн ажил гүйцэтгэсэн.` : ''}`);
		if (key === 'improvements' && report.improvementQuota) {
			bullet(doc, `Гэрээний сайжруулалтын ${report.improvementQuota.limit} цагаас ${report.improvementQuota.used} цагийг ашигласан.`);
		}
		chartRow(doc, [
			{ title: 'Хүн цаг — систем', kind: 'bars', data: sumBy(section.tickets, (r) => text(r.System), (r) => ticketHours(key, r)) },
			{ title: 'Төлөв', kind: 'split', data: { 'Шийдвэрлэсэн': section.resolved, 'Нээлттэй': section.open } },
		], 130);
		table(doc, ticketColumns([{ header: 'Хүн цаг', width: 40, align: 'right' }]),
			section.tickets.map((r) => ticketCells(r, [ticketHours(key, r) ? String(ticketHours(key, r)) : ''])));
	}

	heading(doc, ++n, 'SLA хугацаанд шийдвэрлээгүй тикетүүдийн алдангийн мэдээлэл');
	const { penalties } = report;
	if (penalties.tickets.length) {
		bullet(doc, `SLA-ийн засварлах хугацаа хэтэрсэн ${penalties.tickets.length} тикетийн алдангийн мэдээллийг доор харуулав. Нийт алданги ${money(penalties.total)}₮.`);
		const summary = Object.entries(penalties.byPriority);
		const days = summary.reduce((s, [, p]) => s + p.days, 0);
		table(doc, [
			{ header: 'Доголдлын түвшин', width: usable / 4 }, { header: 'Тикетийн тоо', width: usable / 4, align: 'right' },
			{ header: 'Хэтэрсэн хоног', width: usable / 4, align: 'right' }, { header: 'Алданги (₮)', width: usable / 4, align: 'right' },
		], [
			...summary.map(([p, s]) => [priority(p), String(s.tickets), String(s.days), money(s.amount)]),
			['НИЙТ', String(penalties.tickets.length), String(days), money(penalties.total)],
		], true);
		const fixed = 55 + 60 + 45 + 50 + 50 + 35 + 55 + 80;
		table(doc, [
			{ header: 'Ticket', width: 55 }, { header: 'Гарчиг', width: usable - fixed }, { header: 'Систем', width: 60 },
			{ header: 'Гэрээ', width: 45 }, { header: 'Түвшин', width: 50 }, { header: 'Статус', width: 50 },
			{ header: 'Хоног', width: 35, align: 'right' }, { header: 'Алданги (₮)', width: 55, align: 'right' }, { header: 'Тайлбар', width: 80 },
		], [
			...penalties.tickets.map((t) => [t.key, t.summary, t.system, t.contract, priority(t.priority), t.status, String(t.days), money(t.amount), t.note]),
			[`НИЙТ — ${penalties.tickets.length} тикет`, '', '', '', '', '', String(days), money(penalties.total), ''],
		], true);
	} else bullet(doc, 'SLA хугацаа хэтэрсэн тикет бүртгэгдээгүй.');
	if (report.carriedOver.length) {
		const open = report.carriedOver.filter((r) => !isResolved(r)).length;
		bullet(doc, `Өмнөх үеэс шилжсэн ${report.carriedOver.length} тикет (сарын эцэст нээлттэй ${open}):`);
		table(doc, ticketColumns(), report.carriedOver.map((r) => ticketCells(r)));
	} else bullet(doc, 'Өмнөх үеэс шилжсэн хаагдаагүй тикет байхгүй.');

	// Signatures
	ensureSpace(doc, 140);
	doc.moveDown(2);
	const y = doc.y;
	signature(doc, MARGIN, y, 'Хүлээлгэн өгсөн:', { organization: config.contractor ?? 'Зеро Технологи ХХК', ...config.signer });
	const left = doc.y;
	signature(doc, MARGIN + usable / 2 + 10, y, 'Хүлээн авсан:', { organization: config.client, ...config.receiver });
	doc.y = Math.max(left, doc.y) + 20;
	doc.font(FONT).fontSize(10).text(`Боловсруулсан огноо: ${generatedAt.getUTCFullYear()}/${pad(generatedAt.getUTCMonth() + 1)}/${pad(generatedAt.getUTCDate())}`, MARGIN, doc.y, { width: usable, align: 'center' });

	const { count } = doc.bufferedPageRange();
	for (let i = 0; i < count; i++) {
		doc.switchToPage(i);
		doc.page.margins.bottom = 0; // footer sits below the content area; without this pdfkit adds a page
		doc.image(LOGO, MARGIN, 18, { height: 18 });
		doc.font(FONT).fontSize(8).fillColor('black').text(String(i + 1), MARGIN, doc.page.height - MARGIN + 15, { width: usable, align: 'right', lineBreak: false });
	}
	doc.end();
	return done;
}
