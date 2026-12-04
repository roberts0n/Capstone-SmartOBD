export const CAMPOS_GETAPI = [
  'vin',
  'patente',
  'marca',
  'modelo',
  'anio',
  'combustible',
] as const;
export type CampoGetapi = (typeof CAMPOS_GETAPI)[number];

export interface VehiculoTaller {
  id: string;
  tallerId: string;
  clienteId: string;
  vin: string | null;
  patente: string | null;
  marca: string | null;
  modelo: string | null;
  anio: number | null;
  combustible: string | null;
  antecedentesVehiculo: string | null;
  camposGetapi?: readonly CampoGetapi[];
  creadoPor: string;
  creadoEn: string;
  actualizadoEn: string;
}

export type TipoCombustible = 'gasolina' | 'diesel';

export interface NuevoVehiculoTaller {
  clienteId: string;
  vin?: string | null;
  patente: string;
  marca?: string | null;
  modelo?: string | null;
  anio?: number | null;
  combustible?: string | null;
  antecedentesVehiculo?: string | null;
  camposGetapi?: readonly CampoGetapi[];
}
