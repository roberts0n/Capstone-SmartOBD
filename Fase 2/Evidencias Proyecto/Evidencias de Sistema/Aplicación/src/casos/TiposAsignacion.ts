import type {
  CasoDiagnostico,
  PrioridadCasoDiagnostico,
} from './TiposCasoDiagnostico';
import type { MecanicoParaRecomendacion } from './TiposRecomendacionMecanico';

export type MecanicoAsignable = MecanicoParaRecomendacion;

export interface NuevaAsignacionCaso {
  casoId: string;
  mecanicoId: string;
  prioridad?: PrioridadCasoDiagnostico;
  nota?: string | null;
}

export interface ResultadoAsignacionCaso {
  asignacionId: string;
  caso: CasoDiagnostico;
}
