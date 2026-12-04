import type { MecanicoParaRecomendacion } from '../../supabase/functions/_shared/RecomendacionMecanico';

export type {
  EstadoDisponibilidadMecanico,
  MecanicoParaRecomendacion,
} from '../../supabase/functions/_shared/RecomendacionMecanico';

export interface ResumenCasoRecomendacion {
  antecedentes: string | null;
  resumenEscaneo: string;
}

export interface ResultadoRecomendacionMecanico {
  origen: 'regla' | 'claude';
  especialidad: string | null;
  justificacion: string;
  advertencia: string;
  mecanicoRecomendado: MecanicoParaRecomendacion | null;
  motivoSeleccion: string | null;
  resumenCaso: ResumenCasoRecomendacion;
}

export interface ErrorRecomendacionMecanico {
  codigo?: string;
  error?: string;
}
