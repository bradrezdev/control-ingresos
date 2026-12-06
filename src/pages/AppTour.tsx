import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, CreditCard, Plus, Wallet } from "lucide-react";
import { Link, useNavigate } from "react-router";
import { PaperCard, ScreenHeader } from "@/components/ui/design";
import { readTourProgress, saveTourProgress, type TourProgress } from "@/features/tour/progress";

const STEPS = [
  {
    title: "Configura tus ingresos",
    icon: Wallet,
    summary: "En Ajustes, abre Ingresos y moneda. Elige cada cuánto cobras, anota cuánto recibes por pago y guarda los cambios.",
    hint: "Para registrar un ingreso puntual, usa «Ingreso» en el formulario de movimientos.",
    action: "Ir a ingresos",
    to: "/settings#ingresos-y-moneda",
  },
  {
    title: "Agrega una tarjeta",
    icon: CreditCard,
    summary: "En Tarjetas, pulsa «Agregar tarjeta». Captura el nombre y los datos de corte y pago. También puedes fijar tu tope mensual de gastos.",
    action: "Agregar tarjeta",
    to: "/cards?sheet=new",
  },
  {
    title: "Registra un movimiento",
    icon: Plus,
    summary: "Pulsa el botón + de la barra inferior. Elige Gasto, Ingreso o A meses, completa los datos y toca «Guardar movimiento».",
    action: "Nuevo movimiento",
    to: "/transactions/new",
  },
] as const;

const PRIMARY = "inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-button px-5 py-2.5 text-center text-sm font-semibold text-hero-text hover:opacity-90";
const SECONDARY = "inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-selected px-4 py-2.5 text-center text-sm font-semibold text-primary hover:bg-day";
const TEXT_BUTTON = "inline-flex min-h-11 items-center justify-center rounded-lg px-3 py-2 text-sm font-semibold text-muted hover:text-primary";

export function AppTour(): React.JSX.Element {
  const navigate = useNavigate();
  const [progress, setProgress] = useState(readTourProgress);
  const heading = useRef<HTMLHeadingElement>(null);
  const { step, status } = progress;
  const complete = status === "complete";
  const stepInfo = STEPS[step] ?? STEPS[0];
  const StepIcon = stepInfo.icon;

  useEffect(() => {
    heading.current?.focus();
  }, [step, complete]);

  function update(next: TourProgress) {
    saveTourProgress(next);
    setProgress(next);
  }

  function skip() {
    update({ ...progress, hideInvitation: true, status: "paused" });
    void navigate("/");
  }

  return (
    <div className="space-y-5">
      <ScreenHeader title="Recorrido de la app" subtitle="Tres pasos para empezar" />
      {complete ? (
        <PaperCard className="space-y-5 p-5 sm:p-6" aria-labelledby="tour-step-heading">
          <div className="grid size-12 place-items-center rounded-xl bg-selected text-primary"><Check aria-hidden /></div>
          <div className="space-y-2">
            <h2 ref={heading} id="tour-step-heading" tabIndex={-1} className="text-title font-bold text-primary">Recorrido completado</h2>
            <p className="text-sm leading-relaxed text-body">Ya sabes dónde configurar tus ingresos, agregar tarjetas y registrar movimientos.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link className={PRIMARY} to="/">Ir a Inicio</Link>
            <button className={SECONDARY} type="button" onClick={() => update({ ...progress, step: 0, status: "in_progress" })}>Reiniciar recorrido</button>
          </div>
        </PaperCard>
      ) : (
        <>
          <PaperCard className="space-y-5 p-5 sm:p-6" aria-labelledby="tour-step-heading">
            <div>
              <p className="text-sm font-semibold text-primary">Paso {step + 1} de {STEPS.length}</p>
              <ol aria-label="Pasos del recorrido" className="mt-2 grid grid-cols-3 gap-1.5">
                {STEPS.map(({ title }, index) => (
                  <li key={title} aria-current={index === step ? "step" : undefined}
                    className={`h-1.5 rounded-full ${index <= step ? "bg-button" : "bg-selected"}`}>
                    <span className="sr-only">{title}</span>
                  </li>
                ))}
              </ol>
            </div>
            <div className="grid size-12 place-items-center rounded-xl bg-selected text-primary"><StepIcon aria-hidden /></div>
            <div className="space-y-2">
              <h2 ref={heading} id="tour-step-heading" tabIndex={-1} className="text-title font-bold text-primary">{stepInfo.title}</h2>
              <p className="text-sm leading-relaxed text-body">{stepInfo.summary}</p>
              {"hint" in stepInfo ? <p className="text-sm leading-relaxed text-muted">{stepInfo.hint}</p> : null}
            </div>
            <Link className={PRIMARY} to={stepInfo.to}
              state={stepInfo.to === "/transactions/new" ? { returnToTour: true } : undefined}
              onClick={() => update({ ...progress, status: "in_progress" })}>
              {stepInfo.action}<ArrowRight className="size-4 shrink-0" aria-hidden />
            </Link>
          </PaperCard>
          <div className="flex flex-wrap items-center justify-between gap-2">
            {step > 0
              ? <button className={TEXT_BUTTON} type="button" onClick={() => update({ ...progress, step: step - 1, status: "in_progress" })}>Atrás</button>
              : <button className={TEXT_BUTTON} type="button" onClick={skip}>Omitir recorrido</button>}
            {step === STEPS.length - 1
              ? <button className={SECONDARY} type="button" onClick={() => update({ ...progress, status: "complete", hideInvitation: true })}>Finalizar recorrido</button>
              : <button className={SECONDARY} type="button" onClick={() => update({ ...progress, step: step + 1, status: "in_progress" })}>Continuar</button>}
          </div>
          {step > 0 ? <button className={TEXT_BUTTON} type="button" onClick={skip}>Omitir recorrido</button> : null}
        </>
      )}
    </div>
  );
}
