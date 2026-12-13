import { Controller, Get } from '@nestjs/common';
import { CurrentUser, Roles } from '../auth/auth.decorators.js';
import {
  type AuthenticatedUser,
  ROLE_CAPABILITIES,
  ROLE_LABELS_AR,
  type UserRole,
} from '../auth/auth.types.js';

export interface WorkspaceAccessResponse {
  workspace:
    | 'customer'
    | 'front_desk'
    | 'kitchen'
    | 'inventory'
    | 'management'
    | 'executive';
  titleAr: string;
  authorized: true;
  verifiedRole: UserRole;
  verifiedRoleLabelAr: string;
  userId: string;
  capabilities: readonly string[];
}

@Controller('workspaces')
export class WorkspacesController {
  private buildAccessResponse(
    user: AuthenticatedUser,
    workspace: WorkspaceAccessResponse['workspace'],
    titleAr: string,
  ): WorkspaceAccessResponse {
    return {
      workspace,
      titleAr,
      authorized: true,
      verifiedRole: user.role,
      verifiedRoleLabelAr: ROLE_LABELS_AR[user.role],
      userId: user.id,
      capabilities: ROLE_CAPABILITIES[user.role],
    };
  }

  @Get('customer')
  @Roles('customer')
  getCustomerWorkspace(
    @CurrentUser() user: AuthenticatedUser,
  ): WorkspaceAccessResponse {
    return this.buildAccessResponse(user, 'customer', 'بوابة الزبون الذكية');
  }

  @Get('front-desk')
  @Roles('receptionist', 'manager', 'owner')
  getFrontDeskWorkspace(
    @CurrentUser() user: AuthenticatedUser,
  ): WorkspaceAccessResponse {
    return this.buildAccessResponse(
      user,
      'front_desk',
      'لوحة الاستقبال وخدمة الصالة',
    );
  }

  @Get('kitchen')
  @Roles('kitchen_staff', 'manager', 'owner')
  getKitchenWorkspace(
    @CurrentUser() user: AuthenticatedUser,
  ): WorkspaceAccessResponse {
    return this.buildAccessResponse(user, 'kitchen', 'مساحة عمليات المطبخ');
  }

  @Get('inventory')
  @Roles('inventory_officer', 'manager', 'owner')
  getInventoryWorkspace(
    @CurrentUser() user: AuthenticatedUser,
  ): WorkspaceAccessResponse {
    return this.buildAccessResponse(
      user,
      'inventory',
      'مساحة إدارة المستودع والمخزون',
    );
  }

  @Get('management')
  @Roles('manager', 'owner')
  getManagementWorkspace(
    @CurrentUser() user: AuthenticatedUser,
  ): WorkspaceAccessResponse {
    return this.buildAccessResponse(
      user,
      'management',
      'لوحة إدارة المطعم والموظفين',
    );
  }

  @Get('executive')
  @Roles('owner')
  getExecutiveWorkspace(
    @CurrentUser() user: AuthenticatedUser,
  ): WorkspaceAccessResponse {
    return this.buildAccessResponse(
      user,
      'executive',
      'لوحة المالك والحوكمة العليا',
    );
  }
}
