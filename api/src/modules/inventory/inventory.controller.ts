import type { Request, Response } from "express";
import { getMembership } from "../../http/request-context.js";
import { parse } from "../../http/validate.js";
import type { InventoryService } from "./inventory.service.js";
import type { TransferService } from "./transfer.service.js";
import {
  adjustStockSchema,
  createTransferSchema,
  listMovementsQuerySchema,
  listStockQuerySchema,
  listTransfersQuerySchema,
  receiveStockSchema,
  stockParamsSchema,
  transferParamsSchema,
  variantStockParamsSchema,
} from "./inventory.schemas.js";

export class InventoryController {
  constructor(
    private readonly inventory: InventoryService,
    private readonly transfers: TransferService,
  ) {}

  // Stock

  stockAtLocation = async (req: Request, res: Response) => {
    const { locationId } = parse(stockParamsSchema, req.params);
    const query = parse(listStockQuerySchema, req.query);
    const page = await this.inventory.stockAtLocation(getMembership(req), locationId, query);
    res.json({ data: page.items, meta: { nextCursor: page.nextCursor } });
  };

  stockForVariant = async (req: Request, res: Response) => {
    const { variantId } = parse(variantStockParamsSchema, req.params);
    res.json({ data: await this.inventory.stockForVariant(getMembership(req), variantId) });
  };

  receive = async (req: Request, res: Response) => {
    const { locationId } = parse(stockParamsSchema, req.params);
    const { lines, reference, note } = parse(receiveStockSchema, req.body);
    await this.inventory.receive(getMembership(req), locationId, lines, { reference, note });
    res.status(204).end();
  };

  adjust = async (req: Request, res: Response) => {
    const { locationId } = parse(stockParamsSchema, req.params);
    const { lines, reason, note } = parse(adjustStockSchema, req.body);
    await this.inventory.adjust(getMembership(req), locationId, lines, reason, note);
    res.status(204).end();
  };

  movements = async (req: Request, res: Response) => {
    const query = parse(listMovementsQuerySchema, req.query);
    const page = await this.inventory.movements(getMembership(req), query);
    res.json({ data: page.items, meta: { nextCursor: page.nextCursor } });
  };

  // Transfers

  listTransfers = async (req: Request, res: Response) => {
    const query = parse(listTransfersQuerySchema, req.query);
    const page = await this.transfers.list(getMembership(req), query);
    res.json({ data: page.items, meta: { nextCursor: page.nextCursor } });
  };

  getTransfer = async (req: Request, res: Response) => {
    const { transferId } = parse(transferParamsSchema, req.params);
    res.json({ data: await this.transfers.get(getMembership(req), transferId) });
  };

  createTransfer = async (req: Request, res: Response) => {
    const input = parse(createTransferSchema, req.body);
    res.status(201).json({ data: await this.transfers.create(getMembership(req), input) });
  };

  receiveTransfer = async (req: Request, res: Response) => {
    const { transferId } = parse(transferParamsSchema, req.params);
    res.json({ data: await this.transfers.receive(getMembership(req), transferId) });
  };

  cancelTransfer = async (req: Request, res: Response) => {
    const { transferId } = parse(transferParamsSchema, req.params);
    res.json({ data: await this.transfers.cancel(getMembership(req), transferId) });
  };
}
