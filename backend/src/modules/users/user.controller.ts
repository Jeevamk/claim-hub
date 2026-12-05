import type { Request, Response } from "express";
import * as userService from "./user.service";
import type { CreateUserInput, ListUsersQuery, UpdateUserInput } from "./user.validation";

type IdParams = { id: string };

export const list = async (req: Request, res: Response) => {
  const { items, meta } = await userService.listUsers(req.query as unknown as ListUsersQuery);
  res.json({ success: true, data: items, meta });
};

export const getById = async (req: Request<IdParams>, res: Response) => {
  res.json({ success: true, data: await userService.getUser(req.params.id) });
};

export const create = async (req: Request, res: Response) => {
  const user = await userService.createUser(req.body as CreateUserInput);
  res.status(201).json({ success: true, data: user });
};

export const update = async (req: Request<IdParams>, res: Response) => {
  const user = await userService.updateUser(
    req.auth!.userId,
    req.params.id,
    req.body as UpdateUserInput,
  );
  res.json({ success: true, data: user });
};
