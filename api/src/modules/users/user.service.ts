import { AppError, ConflictError, NotFoundError, UnauthorizedError } from "../../lib/errors.js";
import { generateToken, hashPassword, verifyPassword } from "../../lib/crypto.js";
import type { TransactionRunner } from "../../lib/transaction.js";
import type { AuditRepository } from "../audit/audit.repository.js";
import type { AccountRepository } from "./account.repository.js";
import type { UserRepository } from "./user.repository.js";
import { toUserDto, type UserDto } from "./user.dto.js";
import type { UpdateProfileInput } from "./user.schemas.js";

export interface AccountRepos {
  accounts: AccountRepository;
  audit: AuditRepository;
}

export class UserService {
  constructor(
    private readonly users: UserRepository,
    private readonly transaction: TransactionRunner<AccountRepos>,
  ) {}

  async getById(userId: string): Promise<UserDto> {
    const user = await this.users.findById(userId);
    if (!user) throw new NotFoundError("User");
    return toUserDto(user);
  }

  async updateProfile(userId: string, input: UpdateProfileInput): Promise<UserDto> {
    const user = await this.users.updateProfile(userId, input);
    return toUserDto(user);
  }

  /**
   * Deletes the account (right to erasure). Requires the password, and refuses while the user
   * is the only owner of a business — ownership must be handed over first.
   */
  async deleteAccount(userId: string, password: string): Promise<void> {
    const user = await this.users.findById(userId);
    if (!user) throw new UnauthorizedError();
    if (!(await verifyPassword(user.passwordHash, password))) {
      throw new AppError(400, "INVALID_CURRENT_PASSWORD", "Password is incorrect");
    }
    const unusableHash = await hashPassword(generateToken());

    await this.transaction(async ({ accounts, audit }) => {
      const soleOwned = await accounts.soleOwnedBusinessNames(userId);
      if (soleOwned.length > 0) {
        throw new ConflictError("Hand over ownership of your businesses before deleting your account", "SOLE_OWNER", {
          businesses: soleOwned,
        });
      }
      await accounts.erase(userId, unusableHash);
      await audit.record({ actorUserId: userId, action: "account.deleted", targetType: "user", targetId: userId });
    });
  }
}
