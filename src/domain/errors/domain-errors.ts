export class EmailAlreadyInUseError extends Error {
  constructor(message = 'email already in use') {
    super(message);
    this.name = 'EmailAlreadyInUseError';
    Object.setPrototypeOf(this, EmailAlreadyInUseError.prototype);
  }
}

export class InvalidCredentialsError extends Error {
  constructor(message = 'invalid credentials') {
    super(message);
    this.name = 'InvalidCredentialsError';
    Object.setPrototypeOf(this, InvalidCredentialsError.prototype);
  }
}

export class UserNotFoundError extends Error {
  constructor(message = 'user not found') {
    super(message);
    this.name = 'UserNotFoundError';
    Object.setPrototypeOf(this, UserNotFoundError.prototype);
  }
}

export class InvalidUserRoleError extends Error {
  constructor(message = 'invalid user role') {
    super(message);
    this.name = 'InvalidUserRoleError';
    Object.setPrototypeOf(this, InvalidUserRoleError.prototype);
  }
}

export class UserInactivatedError extends Error {
  constructor(message = 'user is inactive') {
    super(message);
    this.name = 'UserInactivatedError';
    Object.setPrototypeOf(this, UserInactivatedError.prototype);
  }
}

export class CpfAlreadyInUseError extends Error {
  constructor(message = 'cpf already in use') {
    super(message);
    this.name = 'CpfAlreadyInUseError';
    Object.setPrototypeOf(this, CpfAlreadyInUseError.prototype);
  }
}

export class EmployeeCodeAlreadyInUseError extends Error {
  constructor(message = 'employee code already in use') {
    super(message);
    this.name = 'EmployeeCodeAlreadyInUseError';
    Object.setPrototypeOf(this, EmployeeCodeAlreadyInUseError.prototype);
  }
}

export class LastActiveEmployeeError extends Error {
  constructor(message = 'cannot inactivate the last active employee') {
    super(message);
    this.name = 'LastActiveEmployeeError';
    Object.setPrototypeOf(this, LastActiveEmployeeError.prototype);
  }
}
