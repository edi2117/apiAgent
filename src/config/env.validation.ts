import * as Joi from 'joi';

export const envValidationSchema = Joi.object({
  PORT: Joi.number().integer().positive().required(),
  MONGODB_URI: Joi.string().uri().required(),
  REDIS_HOST: Joi.string().min(1).required(),
  REDIS_PORT: Joi.number().integer().positive().required(),
  JWT_SECRET: Joi.string().min(16).required(),
  JWT_EXPIRES_IN: Joi.number().integer().positive().max(86400).required(),
});
