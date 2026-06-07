import {
  registerDecorator,
  ValidationOptions,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';

@ValidatorConstraint({ name: 'IsValidUf', async: false })
class IsValidUfConstraint implements ValidatorConstraintInterface {
  private static readonly UFS = new Set([
    'AC',
    'AL',
    'AP',
    'AM',
    'BA',
    'CE',
    'DF',
    'ES',
    'GO',
    'MA',
    'MT',
    'MS',
    'MG',
    'PA',
    'PB',
    'PR',
    'PE',
    'PI',
    'RJ',
    'RN',
    'RS',
    'RO',
    'RR',
    'SC',
    'SP',
    'SE',
    'TO',
  ]);

  validate(value: unknown): boolean {
    return typeof value === 'string' && IsValidUfConstraint.UFS.has(value);
  }

  defaultMessage(): string {
    return 'state must be a valid Brazilian UF';
  }
}

export function IsValidUf(options?: ValidationOptions) {
  return function (object: object, propertyName: string): void {
    registerDecorator({
      name: 'IsValidUf',
      target: object.constructor,
      propertyName,
      options,
      validator: IsValidUfConstraint,
    });
  };
}
