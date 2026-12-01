/* Período dos relatórios e o período anterior equivalente (para comparar). */
import { dataBr, diaDeIso, isoDoDia, partes } from "./dados";

export const PERIODOS = {
  hoje: "Hoje",
  "7d": "Últimos 7 dias",
  "30d": "Últimos 30 dias",
  mes: "Este mês",
  "mes-passado": "Mês passado",
  "12m": "Últimos 12 meses",
  ano: "Este ano",
  personalizado: "Personalizado",
} as const;
export type CodigoPeriodo = keyof typeof PERIODOS;

export type Intervalo = { de: number; ate: number };
export type Periodo = Intervalo & { codigo: CodigoPeriodo; rotulo: string; anterior: Intervalo; rotuloAnterior: string };

const primeiroDoMes = (ano: number, mes: number) => diaDeIso(`${ano}-${String(mes).padStart(2, "0")}-01`);
const ultimoDoMes = (ano: number, mes: number) => (mes === 12 ? primeiroDoMes(ano + 1, 1) : primeiroDoMes(ano, mes + 1)) - 1;
const voltaMes = (ano: number, mes: number, n = 1) => {
  const t = ano * 12 + (mes - 1) - n;
  return { ano: Math.floor(t / 12), mes: (t % 12) + 1 };
};
const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Lê ?periodo=&de=&ate= e devolve o intervalo (dias, inclusive) e o anterior. */
export function resolverPeriodo(p: { periodo?: string; de?: string; ate?: string }, hoje: number, inicioDados: number): Periodo {
  const codigo: CodigoPeriodo = p.periodo && p.periodo in PERIODOS ? (p.periodo as CodigoPeriodo) : "mes";
  const { ano, mes, dia } = partes(hoje);
  let de = hoje;
  let ate = hoje;
  let anterior: Intervalo;
  switch (codigo) {
    case "hoje":
      anterior = { de: hoje - 1, ate: hoje - 1 };
      break;
    case "7d":
      de = hoje - 6;
      anterior = { de: de - 7, ate: de - 1 };
      break;
    case "30d":
      de = hoje - 29;
      anterior = { de: de - 30, ate: de - 1 };
      break;
    case "mes": {
      de = primeiroDoMes(ano, mes);
      const m = voltaMes(ano, mes);
      const ini = primeiroDoMes(m.ano, m.mes);
      anterior = { de: ini, ate: Math.min(ini + (dia - 1), ultimoDoMes(m.ano, m.mes)) };
      break;
    }
    case "mes-passado": {
      const m = voltaMes(ano, mes);
      de = primeiroDoMes(m.ano, m.mes);
      ate = ultimoDoMes(m.ano, m.mes);
      const m2 = voltaMes(ano, mes, 2);
      anterior = { de: primeiroDoMes(m2.ano, m2.mes), ate: ultimoDoMes(m2.ano, m2.mes) };
      break;
    }
    case "12m":
      de = hoje - 364;
      anterior = { de: de - 365, ate: de - 1 };
      break;
    case "ano":
      de = diaDeIso(`${ano}-01-01`);
      anterior = { de: diaDeIso(`${ano - 1}-01-01`), ate: diaDeIso(`${ano - 1}-01-01`) + (hoje - de) };
      break;
    case "personalizado": {
      const a = p.de && ISO.test(p.de) ? diaDeIso(p.de) : hoje - 29;
      const b = p.ate && ISO.test(p.ate) ? diaDeIso(p.ate) : hoje;
      de = Math.max(inicioDados, Math.min(a, b));
      ate = Math.min(hoje, Math.max(a, b));
      const n = ate - de + 1;
      anterior = { de: de - n, ate: de - 1 };
      break;
    }
  }
  const rotulo = codigo === "personalizado" ? `${dataBr(de)} a ${dataBr(ate)}` : de === ate ? `${PERIODOS[codigo]} · ${dataBr(de)}` : `${PERIODOS[codigo]} · ${dataBr(de)} a ${dataBr(ate)}`;
  const rotuloAnterior = anterior.de === anterior.ate ? dataBr(anterior.de) : `${dataBr(anterior.de)} a ${dataBr(anterior.ate)}`;
  return { codigo, de, ate, anterior, rotulo, rotuloAnterior };
}

export const noIntervalo = (dia: number, i: Intervalo) => dia >= i.de && dia <= i.ate;
export { isoDoDia };
