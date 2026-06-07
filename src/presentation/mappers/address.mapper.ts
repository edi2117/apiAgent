import type { Address } from '../../domain/entities/address.entity';
import type { AddressDto } from '../dtos/address.dto';

export function addressDtoToEntity(
  dto: AddressDto | null | undefined,
): Address | null {
  if (!dto) return null;
  return {
    street: dto.street,
    number: dto.number,
    complement: dto.complement ?? null,
    neighborhood: dto.neighborhood,
    city: dto.city,
    state: dto.state,
    zipCode: dto.zipCode,
  };
}
