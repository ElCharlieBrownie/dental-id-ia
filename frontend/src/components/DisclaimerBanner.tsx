import { ShieldAlert } from "lucide-react";

/** Permanent forensic disclaimer (RF-21). Rendered on every view. */
export function DisclaimerBanner() {
  return (
    <div className="disclaimer" role="note">
      <ShieldAlert aria-hidden="true" size={18} />
      <p>
        Herramienta de <strong>apoyo pericial</strong>: ningún resultado generado por IA es una
        identificación concluyente. Todo hallazgo requiere revisión de un especialista forense.
        Utilice solo imágenes sintéticas o expresamente autorizadas, sin datos personales reales.
      </p>
    </div>
  );
}
