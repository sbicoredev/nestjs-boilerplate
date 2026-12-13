import {
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";

import type { USER_ROLE_MAP } from "~/common/constants/mappings.js";
import { type Paginated, paginate } from "~/common/dtos/paginated.dto.js";
import { normalizeEmail } from "~/common/utils/normalize-email.js";

import type { ListUsersQueryDto } from "./dto/list-users-query.dto.js";
import { User } from "./entities/user.entity.js";
import { usersErrors } from "./users-errors.js";

const PG_UNIQUE_VIOLATION = "23505";

export interface CreateUserInput {
  email: string;
  name: string;
  passwordHash: string;
  role?: keyof typeof USER_ROLE_MAP;
  emailVerified?: boolean;
}

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User) private readonly userRepository: Repository<User>
  ) {}

  findById(id: string): Promise<User | null> {
    return this.userRepository.findOneBy({ id });
  }

  findByEmail(email: string): Promise<User | null> {
    return this.userRepository.findOneBy({ email: normalizeEmail(email) });
  }

  /** Like findByEmail, but also selects the (normally hidden) password hash. */
  findByEmailWithPasswordHash(email: string): Promise<User | null> {
    return this.userRepository
      .createQueryBuilder("user")
      .addSelect("user.passwordHash")
      .where("user.email = :email", { email: normalizeEmail(email) })
      .getOne();
  }

  /** @throws ConflictException (auth.email_taken) when the address is in use */
  async create(input: CreateUserInput): Promise<User> {
    const user = this.userRepository.create({
      email: normalizeEmail(input.email),
      name: input.name.trim(),
      passwordHash: input.passwordHash,
      role: input.role ?? "user",
      emailVerifiedAt: input.emailVerified ? new Date() : null,
    });
    try {
      return await this.userRepository.save(user);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException(
          {
            code: "auth.email_taken",
            message: "An account with this email address already exists",
          },
          { cause: error }
        );
      }
      throw error;
    }
  }

  async markEmailVerified(userId: string): Promise<void> {
    await this.userRepository.update(
      { id: userId },
      { emailVerifiedAt: new Date() }
    );
  }

  async updatePasswordHash(
    userId: string,
    passwordHash: string
  ): Promise<void> {
    await this.userRepository.update({ id: userId }, { passwordHash });
  }

  async findAll(query: ListUsersQueryDto): Promise<Paginated<User>> {
    const [users, total] = await this.userRepository.findAndCount({
      order: { [query.sort]: query.order },
      skip: query.skip,
      take: query.limit,
    });
    return paginate(users, total, query);
  }

  async findOneOrFail(id: string): Promise<User> {
    const user = await this.findById(id);
    if (!user) {
      throw new NotFoundException(usersErrors.notFound(id));
    }
    return user;
  }

  /** Soft-deletes the user. Their refresh tokens stop working because the refresh flow re-loads the (now hidden) user. */
  async remove(id: string): Promise<User> {
    const user = await this.findOneOrFail(id);
    await this.userRepository.softRemove(user);
    return user;
  }
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { driverError?: { code?: string } }).driverError?.code ===
      PG_UNIQUE_VIOLATION
  );
}
