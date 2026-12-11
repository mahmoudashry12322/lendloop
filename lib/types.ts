export type Role = "user" | "admin";

export interface Actor {
  userId: string;
  role: Role;
}

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  trustedLender: boolean;
}

export interface PublicTool {
  id: string;
  name: string;
  category: string;
}

export interface ToolCard {
  id: string;
  name: string;
  category: string;
  condition: string;
  description: string;
  ownerName: string;
  available: boolean;
  removed: boolean;
  isMine: boolean;
}

export type RequestStatus = "pending" | "approved" | "declined" | "returned" | "cancelled";

export interface ActivityItem {
  kind: string;
  detail: string;
  at: number;
}

export interface RequestRow {
  id: string;
  toolName: string;
  category: string;
  ownerName: string;
  borrowerName: string;
  startDate: string;
  endDate: string;
  status: RequestStatus;
  overdue: boolean;
  isOwner: boolean;
  isBorrower: boolean;
  activity: ActivityItem[];
}

export interface ToolInput {
  name: string;
  category: string;
  condition: string;
  description: string;
}
