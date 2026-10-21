import type { Request, Response } from "express";
import { getAuth } from "../../http/request-context.js";
import { parse } from "../../http/validate.js";
import type { UserService } from "./user.service.js";
import { deleteAccountSchema, updateProfileSchema } from "./user.schemas.js";

export class UserController {
  constructor(private readonly users: UserService) {}

  getMe = async (req: Request, res: Response) => {
    const user = await this.users.getById(getAuth(req).userId);
    res.json({ data: user });
  };

  updateMe = async (req: Request, res: Response) => {
    const input = parse(updateProfileSchema, req.body);
    const user = await this.users.updateProfile(getAuth(req).userId, input);
    res.json({ data: user });
  };

  deleteMe = async (req: Request, res: Response) => {
    const { password } = parse(deleteAccountSchema, req.body);
    await this.users.deleteAccount(getAuth(req).userId, password);
    res.status(204).end();
  };
}
