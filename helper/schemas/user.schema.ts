import { CASHIER_TYPE, USER_TYPE } from '../types/user.type';
import { z } from 'zod';

// Base común a todos - number ahora es nullable
const baseSchema = z.object({
  number: z.number().nullable(),
  name: z.string().min(1),
  user_type: z.nativeEnum(USER_TYPE),
});

// Schema para CASHIER con cashier_type: STREET
const cashierStreetSchema = baseSchema
  .extend({
    user_type: z.literal(USER_TYPE.CASHIER),
    cashier_type: z.literal(CASHIER_TYPE.STREET),
    fee: z.number(),
    fee_plus: z.number(),
  })
  .refine((data) => data.number !== null, {
    message: 'Number is required for CASHIER users',
    path: ['number'],
  });

// Schema para CASHIER con cashier_type: PC
const cashierPCSchema = baseSchema
  .extend({
    user_type: z.literal(USER_TYPE.CASHIER),
    cashier_type: z.literal(CASHIER_TYPE.PC),
    fee: z.number(),
    fee_plus: z.number(),
    username: z.string().min(1, 'Username is required'),
    password: z.string().min(1, 'Password is required'),
  })
  .refine((data) => data.number !== null, {
    message: 'Number is required for CASHIER users',
    path: ['number'],
  });

// Schema para ADMIN (requiere number)
const adminSchema = baseSchema
  .extend({
    user_type: z.literal(USER_TYPE.ADMIN),
    cashier_type: z.null().optional(),
    fee: z.null().optional(),
    fee_plus: z.null().optional(),
    username: z.string().min(1, 'Username is required'),
    password: z.string().min(1, 'Password is required'),
  })
  .refine((data) => data.number !== null, {
    message: 'Number is required for ADMIN users',
    path: ['number'],
  });

// Schema para OWNER (number opcional)
const ownerSchema = baseSchema.extend({
  user_type: z.literal(USER_TYPE.OWNER),
  cashier_type: z.null().optional(),
  fee: z.null().optional(),
  fee_plus: z.null().optional(),
  username: z.string().min(1, 'Username is required'),
  password: z.string().min(1, 'Password is required'),
});

// Schema para CAPITALIST (number opcional)
const capitalistSchema = baseSchema.extend({
  user_type: z.literal(USER_TYPE.CAPITALIST),
  cashier_type: z.null().optional(),
  fee: z.null().optional(),
  fee_plus: z.null().optional(),
  username: z.string().min(1, 'Username is required'),
  password: z.string().min(1, 'Password is required'),
});

// Schema para SUPERADMIN (number opcional)
const superAdminSchema = baseSchema.extend({
  user_type: z.literal(USER_TYPE.SUPERADMIN),
  cashier_type: z.null().optional(),
  fee: z.null().optional(),
  fee_plus: z.null().optional(),
  username: z.string().min(1, 'Username is required'),
  password: z.string().min(1, 'Password is required'),
});

// Unión final - orden jerárquico: OWNER -> CAPITALIST -> SUPERADMIN -> ADMIN -> CASHIER
export const UserSchema = z.union([
  cashierStreetSchema,
  cashierPCSchema,
  adminSchema,
  ownerSchema,
  capitalistSchema,
  superAdminSchema,
]);

// El input de teléfono de la web manda string ('' al vaciarlo); la columna es BIGINT.
const phoneSchema = z.union([
  z.number().int(),
  z
    .string()
    .regex(/^[0-9]{0,15}$/)
    .transform((value) => (value === '' ? null : Number(value))),
  z.null(),
]);

// Lista blanca de campos editables de un usuario (PUT /api/private/user/:id).
// z.object descarta las claves desconocidas: password_hash, organization_id, disabled, locked_until, user_id, etc.
const updateUserBaseSchema = z.object({
  number: z.number().int().nullable().optional(),
  name: z.string().optional(),
  last_name: z.string().nullable().optional(),
  address: z.string().nullable().optional(),
  email: z.string().nullable().optional(),
  phone: phoneSchema.optional(),
  // Los cajeros STREET no tienen username (null): la web lo manda igual, se trata como "sin cambio"
  username: z.string().min(1).nullable().optional(),
  user_type: z.enum(USER_TYPE).optional(),
  cashier_type: z.enum(CASHIER_TYPE).nullable().optional(),
  fee: z.number().nullable().optional(),
  fee_plus: z.number().nullable().optional(),
  group_id: z.uuid().nullable().optional(),
});

export const updateUserSchema = updateUserBaseSchema.transform(({ username, ...rest }) =>
  // username null (cajeros STREET) equivale a "sin cambio": la clave se omite
  username == null ? rest : { ...rest, username }
);

// Bloqueo / desbloqueo de un usuario (PUT /api/private/user/:id/disabled)
export const setUserDisabledSchema = z.object({ disabled: z.boolean() });
