import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';

import {
  CpfAlreadyInUseError,
  EmailAlreadyInUseError,
  EmployeeCodeAlreadyInUseError,
  InvalidCredentialsError,
  InvalidUserRoleError,
  LastActiveEmployeeError,
  UserInactivatedError,
  UserNotFoundError,
} from '../../domain/errors/domain-errors';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const mapped = this.mapException(exception, request);
    const body =
      typeof mapped.message === 'object' && mapped.message !== null
        ? mapped.message
        : { message: mapped.message };

    response.status(mapped.status).json(body);
  }

  private mapException(
    exception: unknown,
    request: Request,
  ): { status: number; message: string | object } {
    if (exception instanceof HttpException) {
      const exceptionResponse = exception.getResponse();
      const status = exception.getStatus();
      const message =
        typeof exceptionResponse === 'string'
          ? exceptionResponse
          : exceptionResponse;
      return { status, message };
    }

    if (exception instanceof EmailAlreadyInUseError) {
      return { status: HttpStatus.CONFLICT, message: 'email already in use' };
    }
    if (exception instanceof CpfAlreadyInUseError) {
      return { status: HttpStatus.CONFLICT, message: 'cpf already in use' };
    }
    if (exception instanceof EmployeeCodeAlreadyInUseError) {
      return {
        status: HttpStatus.CONFLICT,
        message: 'employee code already in use',
      };
    }
    if (exception instanceof InvalidCredentialsError) {
      return {
        status: HttpStatus.UNAUTHORIZED,
        message: 'invalid credentials',
      };
    }
    if (exception instanceof UserInactivatedError) {
      return { status: HttpStatus.FORBIDDEN, message: 'user is inactive' };
    }
    if (exception instanceof UserNotFoundError) {
      return { status: HttpStatus.NOT_FOUND, message: 'user not found' };
    }
    if (exception instanceof InvalidUserRoleError) {
      return { status: HttpStatus.BAD_REQUEST, message: exception.message };
    }
    if (exception instanceof LastActiveEmployeeError) {
      return {
        status: HttpStatus.CONFLICT,
        message: 'cannot inactivate the last active employee',
      };
    }

    this.logger.error(
      `Unexpected error on ${request.method} ${request.url}`,
      exception instanceof Error ? exception.stack : String(exception),
    );
    return {
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      message: 'internal server error',
    };
  }
}
