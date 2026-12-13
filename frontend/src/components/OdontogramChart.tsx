import { formatFdiLabel } from "../services/fdiCatalog";
import type { DentalFinding } from "../types";

/**
 * Source odontogram (T-09.1 corrected concept): each panel renders ONLY
 * the findings recorded in its own source analysis (AM or PM). The T-07
 * comparison result is never used for colouring here; it is shown in
 * the table and in the independent detail indicator instead.
 *
 * Marks (from recorded finding fields only):
 * - PRESENT + restorationVisible -> filled dot
 * - PRESENT + crownVisible       -> thick inner border
 * - PRESENT + endodonticTreatmentVisible -> two canal lines
 * - ABSENT (documented)          -> dashed empty outline with ×
 * - UNKNOWN / null characteristic -> ? (not assessable, never absent)
 * - omitted finding              -> neutral, no mark, no inference
 */

const UPPER_CODES = [
  "18", "17", "16", "15", "14", "13", "12", "11",
  "21", "22", "23", "24", "25", "26", "27", "28",
];
const LOWER_CODES = [
  "48", "47", "46", "45", "44", "43", "42", "41",
  "31", "32", "33", "34", "35", "36", "37", "38",
];

function toothWidth(position: number): number {
  if (position <= 3) return 24;
  if (position <= 5) return 27;
  return 31;
}

function findingSummary(finding: DentalFinding | undefined): string {
  if (!finding) return "sin información registrada";
  if (finding.presence === "ABSENT") return "ausencia documentada";
  if (finding.presence === "UNKNOWN") return "presencia desconocida/no evaluable";
  const marks: string[] = ["pieza presente documentada"];
  if (finding.restorationVisible === true) marks.push("restauración visible");
  if (finding.crownVisible === true) marks.push("corona visible");
  if (finding.endodonticTreatmentVisible === true) marks.push("endodoncia visible");
  if (
    finding.restorationVisible === null ||
    finding.crownVisible === null ||
    finding.endodonticTreatmentVisible === null
  ) {
    marks.push("alguna característica no evaluable");
  }
  return marks.join("; ");
}

interface OdontogramPanelProps {
  title: string;
  subtitle?: string;
  /** Recorded findings of THIS source only (null = no analysis selected). */
  findings: DentalFinding[] | null;
  selectedFdi: string | null;
  dimmedFdiCodes?: ReadonlySet<string>;
  onSelect?: (fdiCode: string) => void;
}

export function OdontogramPanel({
  title,
  subtitle,
  findings,
  selectedFdi,
  dimmedFdiCodes,
  onSelect,
}: OdontogramPanelProps) {
  const findingByFdi = new Map((findings ?? []).map((f) => [f.fdiCode, f]));
  const interactive = Boolean(onSelect);
  const W = 600;
  const MARGIN_X = 18;
  const STEP = (W - MARGIN_X * 2) / 16;

  const renderRow = (codes: string[], rectY: number, labelY: number, isUpper: boolean) =>
    codes.map((fdiCode, index) => {
      const position = Number(fdiCode[1]);
      const width = toothWidth(position);
      const cx = MARGIN_X + STEP * (index + 0.5);
      const x = cx - width / 2;
      const height = 46;
      const finding = findingByFdi.get(fdiCode);
      const selected = selectedFdi === fdiCode;
      const dimmed = dimmedFdiCodes?.has(fdiCode) ?? false;
      const label = formatFdiLabel(fdiCode);
      const ariaLabel = `${label}: ${findingSummary(finding)}`;

      const strokeWidth = selected ? 3.2 : 1.6;

      let baseFill = "#ffffff";
      let baseStroke = "#b9cdc6";
      let dash: string | undefined;
      if (finding?.presence === "PRESENT") {
        baseFill = "#f8f3e3";
        baseStroke = "#6b7d74";
      } else if (finding?.presence === "ABSENT") {
        baseFill = "#f7f9f8";
        baseStroke = "#8fa39a";
        dash = "5 3";
      } else if (finding?.presence === "UNKNOWN") {
        baseFill = "#e8edf0";
        baseStroke = "#7a8a94";
      }

      const shape =
        position === 3 ? (
          isUpper ? (
            <path
              d={`M ${x} ${rectY} L ${x + width} ${rectY} L ${x + width} ${rectY + height - 12} L ${cx} ${rectY + height} L ${x} ${rectY + height - 12} Z`}
              fill={baseFill}
              stroke={selected ? "#0d3a47" : baseStroke}
              strokeWidth={strokeWidth}
              strokeDasharray={dash}
              strokeLinejoin="round"
            />
          ) : (
            <path
              d={`M ${x} ${rectY + 12} L ${cx} ${rectY} L ${x + width} ${rectY + 12} L ${x + width} ${rectY + height} L ${x} ${rectY + height} Z`}
              fill={baseFill}
              stroke={selected ? "#0d3a47" : baseStroke}
              strokeWidth={strokeWidth}
              strokeDasharray={dash}
              strokeLinejoin="round"
            />
          )
        ) : (
          <rect
            x={x}
            y={rectY}
            width={width}
            height={height}
            rx={7}
            fill={baseFill}
            stroke={selected ? "#0d3a47" : baseStroke}
            strokeWidth={strokeWidth}
            strokeDasharray={dash}
          />
        );

      const marks: React.ReactNode[] = [];
      if (finding?.presence === "ABSENT") {
        marks.push(
          <text key="absent" x={cx} y={rectY + height / 2 + 7} textAnchor="middle" fontSize="16" fontWeight={700} fill="#7a8a94">
            ×
          </text>,
        );
      }
      if (finding?.presence === "UNKNOWN") {
        marks.push(
          <text key="unknown" x={cx} y={rectY + height / 2 + 8} textAnchor="middle" fontSize="17" fontWeight={700} fill="#5b6b7a">
            ?
          </text>,
        );
      }
      if (finding?.presence === "PRESENT") {
        if (finding.restorationVisible === true) {
          marks.push(
            <circle key="restoration" cx={cx} cy={rectY + height / 2} r={5.5} fill="#ffffff" stroke="#40555f" strokeWidth={1.6} />,
          );
        }
        if (finding.crownVisible === true) {
          marks.push(
            <rect key="crown" x={x + 4} y={rectY + 4} width={width - 8} height={height - 8} rx={5} fill="none" stroke="#0d9488" strokeWidth={2.6} />,
          );
        }
        if (finding.endodonticTreatmentVisible === true) {
          marks.push(
            <g key="endo" stroke="#7a4a21" strokeWidth={2}>
              <line x1={cx - width * 0.16} y1={rectY + 8} x2={cx - width * 0.16} y2={rectY + height - 8} />
              <line x1={cx + width * 0.16} y1={rectY + 8} x2={cx + width * 0.16} y2={rectY + height - 8} />
            </g>,
          );
        }
        if (
          finding.restorationVisible === null ||
          finding.crownVisible === null ||
          finding.endodonticTreatmentVisible === null
        ) {
          marks.push(
            <text key="nullchar" x={x + width - 5} y={rectY + 11} textAnchor="middle" fontSize="10" fontWeight={700} fill="#8a5a12">
              ?
            </text>,
          );
        }
      }

      const content = (
        <>
          {selected ? (
            <rect
              x={x - 4}
              y={rectY - 4}
              width={width + 8}
              height={height + 8}
              rx={9}
              fill="none"
              stroke="#0d9488"
              strokeWidth={1.6}
              strokeDasharray="4 3"
            />
          ) : null}
          {shape}
          {marks}
          <text
            x={cx}
            y={labelY}
            textAnchor="middle"
            fontSize="10"
            fontWeight={selected ? 700 : 500}
            fill="#45616d"
          >
            {fdiCode}
          </text>
          <title>{ariaLabel}</title>
        </>
      );

      if (!interactive) {
        return (
          <g key={fdiCode} opacity={dimmed ? 0.35 : 1}>
            {content}
          </g>
        );
      }
      return (
        <g
          key={fdiCode}
          opacity={dimmed ? 0.35 : 1}
          role="button"
          tabIndex={0}
          aria-label={ariaLabel}
          aria-pressed={selected}
          style={{ cursor: "pointer" }}
          onClick={() => onSelect?.(fdiCode)}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              onSelect?.(fdiCode);
            }
          }}
        >
          {content}
        </g>
      );
    });

  return (
    <section className="card odontogram-panel" aria-labelledby={`od-${title}`}>
      <div className="section-heading">
        <h3 id={`od-${title}`}>{title}</h3>
      </div>
      {subtitle ? <p className="muted" style={{ marginTop: 0 }}>{subtitle}</p> : null}
      <svg
        viewBox="0 0 600 216"
        width="100%"
        role="img"
        aria-label={`${title}: odontograma con hallazgos registrados de esta fuente`}
        style={{ display: "block", height: "auto" }}
      >
        <text x={MARGIN_X} y={20} fontSize="11" fontWeight={700} fill="#5f7482">
          Superior
        </text>
        <line x1={W / 2} y1={26} x2={W / 2} y2={196} stroke="#b9d5ce" strokeDasharray="4 4" />
        {renderRow(UPPER_CODES, 30, 92, true)}
        <text x={MARGIN_X} y={124} fontSize="11" fontWeight={700} fill="#5f7482">
          Inferior
        </text>
        {renderRow(LOWER_CODES, 132, 194, false)}
      </svg>
    </section>
  );
}

function LegendSwatch({ kind }: { kind: string }) {
  const common = { width: 22, height: 16 } as const;
  switch (kind) {
    case "present":
      return (
        <svg {...common} aria-hidden="true"><rect x={2} y={2} width={18} height={12} rx={3} fill="#f8f3e3" stroke="#6b7d74" strokeWidth={1.6} /></svg>
      );
    case "absent":
      return (
        <svg {...common} aria-hidden="true">
          <rect x={2} y={2} width={18} height={12} rx={3} fill="#f7f9f8" stroke="#8fa39a" strokeWidth={1.6} strokeDasharray="4 3" />
          <text x={11} y={12.5} textAnchor="middle" fontSize="10" fontWeight={700} fill="#7a8a94">×</text>
        </svg>
      );
    case "unknown":
      return (
        <svg {...common} aria-hidden="true">
          <rect x={2} y={2} width={18} height={12} rx={3} fill="#e8edf0" stroke="#7a8a94" strokeWidth={1.6} />
          <text x={11} y={12.5} textAnchor="middle" fontSize="10" fontWeight={700} fill="#5b6b7a">?</text>
        </svg>
      );
    case "none":
      return (
        <svg {...common} aria-hidden="true"><rect x={2} y={2} width={18} height={12} rx={3} fill="#ffffff" stroke="#b9cdc6" strokeWidth={1.6} /></svg>
      );
    case "restoration":
      return (
        <svg {...common} aria-hidden="true">
          <rect x={2} y={2} width={18} height={12} rx={3} fill="#f8f3e3" stroke="#6b7d74" strokeWidth={1.4} />
          <circle cx={11} cy={8} r={3.4} fill="#ffffff" stroke="#40555f" strokeWidth={1.4} />
        </svg>
      );
    case "crown":
      return (
        <svg {...common} aria-hidden="true">
          <rect x={2} y={2} width={18} height={12} rx={3} fill="#f8f3e3" stroke="#6b7d74" strokeWidth={1.2} />
          <rect x={5} y={4.5} width={12} height={7} rx={2} fill="none" stroke="#0d9488" strokeWidth={2.2} />
        </svg>
      );
    case "endo":
      return (
        <svg {...common} aria-hidden="true">
          <rect x={2} y={2} width={18} height={12} rx={3} fill="#f8f3e3" stroke="#6b7d74" strokeWidth={1.4} />
          <line x1={9} y1={4} x2={9} y2={12} stroke="#7a4a21" strokeWidth={1.8} />
          <line x1={13} y1={4} x2={13} y2={12} stroke="#7a4a21" strokeWidth={1.8} />
        </svg>
      );
    default:
      return null;
  }
}

/** Legend for recorded findings (per source), NOT for T-07 results. */
export function OdontogramLegend() {
  const items: Array<{ kind: string; label: string }> = [
    { kind: "present", label: "Presente documentada" },
    { kind: "absent", label: "Ausencia documentada" },
    { kind: "unknown", label: "Desconocida / no evaluable" },
    { kind: "none", label: "Sin información registrada" },
    { kind: "restoration", label: "Restauración visible" },
    { kind: "crown", label: "Corona visible" },
    { kind: "endo", label: "Endodoncia visible" },
  ];
  return (
    <ul className="legend-list" aria-label="Leyenda de hallazgos por fuente">
      {items.map((item) => (
        <li key={item.kind}>
          <LegendSwatch kind={item.kind} />
          {item.label}
        </li>
      ))}
    </ul>
  );
}
