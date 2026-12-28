import { MachineConfig } from '../types/brachio';

interface GuideViewProps {
  machine: MachineConfig;
}

export function GuideView({ machine }: GuideViewProps) {
  const maxReach = machine.innerArm + machine.outerArm;

  return (
    <div className="h-full w-full overflow-auto studio-scroll bg-[#ECEEF1] p-4 lg:p-8">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="rounded-xl border border-[#D6DBE2] bg-white p-6 lg:p-8">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#181B20]">
            Come funziona un automa BrachioGraph
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-[#5A6270] max-w-[68ch]">
            Il BrachioGraph è un plotter minimalista a due bracci articolati ideato per essere
            costruito con materiali semplici: tre micro-servomotori SG90, due listelli di legno
            leggero (o stecche da gelato), una molletta per fissare la penna e un controller come
            Raspberry Pi Zero o Arduino. Non utilizza cinghie né guide lineari: ogni posizione sul
            foglio si ottiene ruotando spalla e gomito in modo coordinato.
          </p>

          <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2">
            <div>
              <h2 className="font-display text-base font-semibold text-[#181B20]">
                Cinematica inversa
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-[#5A6270]">
                Per portare la punta della penna in un punto <span className="font-mono text-[#181B20]">(x, y)</span>{' '}
                del foglio, il simulatore risolve le equazioni trigonometriche del braccio a due
                segmenti (<span className="font-mono text-[#181B20]">L1 = {machine.innerArm} mm</span>,{' '}
                <span className="font-mono text-[#181B20]">L2 = {machine.outerArm} mm</span>):
              </p>
              <div className="mt-3 rounded-lg bg-[#F5F6F8] border border-[#E5E9EF] p-4 font-mono text-xs leading-relaxed text-[#181B20]">
                <div>cos(θ₂) = (x² + y² − L₁² − L₂²) / (2·L₁·L₂)</div>
                <div>θ₂ = ± arccos(cos(θ₂))</div>
                <div>θ₁ = atan2(y, x) − atan2(L₂·sin(θ₂), L₁ + L₂·cos(θ₂))</div>
              </div>
              <p className="mt-3 text-xs text-[#5A6270]">
                Raggio massimo raggiungibile attuale: <span className="font-mono tabular-nums text-[#181B20]">{maxReach} mm</span>.
                I segmenti lunghi vengono suddivisi automaticamente ogni{' '}
                <span className="font-mono tabular-nums text-[#181B20]">{machine.segmentStep} mm</span>{' '}
                così il braccio traccia rette precise anziché archi curvati dai servi.
              </p>
            </div>

            <div>
              <h2 className="font-display text-base font-semibold text-[#181B20]">
                Componenti dell&apos;automa
              </h2>
              <ul className="mt-2 space-y-2.5 text-sm text-[#5A6270]">
                <li className="border-b border-[#EEF1F5] pb-2">
                  <strong className="font-medium text-[#181B20]">Servo spalla (θ₁):</strong> fissato
                  sulla base in legno nell&apos;origine (0, 0), muove il braccio interno.
                </li>
                <li className="border-b border-[#EEF1F5] pb-2">
                  <strong className="font-medium text-[#181B20]">Servo gomito (θ₂):</strong> montato
                  capovolto all&apos;estremità di L₁, ruota il braccio esterno che porta la penna.
                </li>
                <li className="border-b border-[#EEF1F5] pb-2">
                  <strong className="font-medium text-[#181B20]">Servo alzata penna:</strong> un terzo
                  SG90 inclina leggermente il braccio esterno per sollevare la punta durante i
                  trasferimenti a vuoto.
                </li>
                <li>
                  <strong className="font-medium text-[#181B20]">Controller:</strong> invia segnali
                  PWM (o comandi G-code via GRBL / Marlin) seguendo la sequenza esportata.
                </li>
              </ul>
            </div>
          </div>

          <div className="mt-8 border-t border-[#E5E9EF] pt-6">
            <h2 className="font-display text-base font-semibold text-[#181B20]">
              Modalità di esportazione
            </h2>
            <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-3 text-sm">
              <div className="rounded-lg bg-[#F5F6F8] p-4">
                <div className="font-medium text-[#181B20]">G-code Cartesiano</div>
                <p className="mt-1 text-xs leading-relaxed text-[#5A6270]">
                  Compatibile con firmware GRBL, Marlin e controller plotter standard tramite
                  coordinate <span className="font-mono">X/Y</span> in millimetri e{' '}
                  <span className="font-mono">M3 S</span> o asse <span className="font-mono">Z</span>.
                </p>
              </div>
              <div className="rounded-lg bg-[#F5F6F8] p-4">
                <div className="font-medium text-[#181B20]">G-code Servo (A/B)</div>
                <p className="mt-1 text-xs leading-relaxed text-[#5A6270]">
                  Esporta direttamente gli angoli <span className="font-mono">θ₁</span> e{' '}
                  <span className="font-mono">θ₂</span> in gradi pre-calcolati per microcontroller
                  leggeri senza cinematica a bordo.
                </p>
              </div>
              <div className="rounded-lg bg-[#F5F6F8] p-4">
                <div className="font-medium text-[#181B20]">JSON e SVG</div>
                <p className="mt-1 text-xs leading-relaxed text-[#5A6270]">
                  Usa il file JSON per pilotare un BrachioGraph Python o l&apos;SVG in scala reale
                  per stampa e plotter vettoriali.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
