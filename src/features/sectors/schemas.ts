import { z } from 'zod'

/**
 * Giro elegido de la lista (business_sectors.code, mismo check que la tabla). La base además verifica que exista:
 * create_organization responde 'Elige un giro de la lista.' y organizations.sector es una llave foránea.
 */
export const sectorCodeSchema = z
  .string()
  .regex(/^[a-z_]{2,40}$/, { error: 'Elige el giro de tu negocio de la lista.' })
