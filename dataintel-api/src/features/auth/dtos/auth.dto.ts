import { Transform } from 'class-transformer';
import { IsEmail, IsNotEmpty, IsString, IsUUID, Matches, MaxLength, MinLength } from 'class-validator';

const Trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));
const NormalizeEmail = () => Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value));

export class EmailDto {
  @NormalizeEmail()
  @IsEmail({}, { message: 'Enter a valid email address.' })
  @MaxLength(254)
  email: string;
}

/** Length over composition rules, as NIST advises; the cap bounds the hashing work. */
export const PASSWORD_MESSAGE = 'Use a password of 10 to 128 characters.';

export class RegisterDto extends EmailDto {
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Enter your name.' })
  @MaxLength(120)
  name: string;

  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Name your workspace.' })
  @MaxLength(120)
  workspaceName: string;

  @IsString()
  @MinLength(10, { message: PASSWORD_MESSAGE })
  @MaxLength(128, { message: PASSWORD_MESSAGE })
  password: string;
}

export class LoginDto extends EmailDto {
  @IsString()
  @IsNotEmpty({ message: 'Enter your password.' })
  @MaxLength(128)
  password: string;
}

export class ChallengeDto {
  @IsUUID()
  challengeId: string;
}

export class VerifyCodeDto extends ChallengeDto {
  @Matches(/^\d{6}$/, { message: 'Enter the 6-digit code.' })
  code: string;
}

export class ResetPasswordDto extends VerifyCodeDto {
  @IsString()
  @MinLength(10, { message: PASSWORD_MESSAGE })
  @MaxLength(128, { message: PASSWORD_MESSAGE })
  password: string;
}

export class ChangePasswordDto {
  @IsString()
  @IsNotEmpty({ message: 'Enter your current password.' })
  @MaxLength(128)
  currentPassword: string;

  @IsString()
  @MinLength(10, { message: PASSWORD_MESSAGE })
  @MaxLength(128, { message: PASSWORD_MESSAGE })
  password: string;
}

export class UpdateProfileDto {
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Enter your name.' })
  @MaxLength(120)
  name: string;
}
