import { createHashRouter } from "react-router-dom";
import Layout from "./components/Layout";
import ProtectedRoute from "./components/ProtectedRoute";
import RouteAccessGuard from "./components/RouteAccessGuard";
import RouteErrorBoundary from "./components/RouteErrorBoundary";
import NotFound from "./pages/NotFound/NotFound";
import Login from "./pages/Auth/Login";
import Register from "./pages/Auth/Register";
import Profile from "./pages/Profile/Profile";
import Dashboard from "./pages/Dashboard/Dashboard";
import HomeRedirect from "./components/HomeRedirect";
import CompanyProfile from "./pages/Company/CompanyProfile";

// ---------- Asset Management (Fuel Station) ----------
import Assets from "./pages/Assets/Assets";
import CreateAsset from "./pages/Assets/CreateAsset";
import EditAsset from "./pages/Assets/EditAsset";
import AssetDetails from "./pages/Assets/AssetDetails";

// ---------- SUPER_ADMIN company management ----------
import OrganizationsEntry from "./pages/Admin/Organizations/OrganizationsEntry";
import OrganizationDetailEntry from "./pages/Admin/Organizations/OrganizationDetailEntry";
import CreateCompanyWizard from "./pages/Admin/Organizations/CreateCompanyWizard";
import Notifications from "./pages/Notifications/Notifications";

// ---------- Authority   ----------

import OrganizationsRejected from "./pages/Authority/Organizations/OrganizationsRejected";
import FuelStations from "./pages/Authority/FuelStations/FuelStations";
import FuelStationsPending from "./pages/Authority/FuelStations/FuelStationsPending";
import FuelStationsRejected from "./pages/Authority/FuelStations/FuelStationsRejected";
import OnboardingPage from "./pages/Onboarding/OnboardingPage";
import OnboardingDetails from "./pages/Onboarding/OnboardingDetails";
import JobOrders from "./pages/JobOrders/JobOrders";
import JobOrderDetails from "./pages/JobOrders/JobOrderDetails";
import AuthorityExternalJobOrders from "./pages/Authority/ExternalJobOrders/AuthorityExternalJobOrders";
import AuthorityExternalJobOrderDetail from "./pages/Authority/ExternalJobOrders/AuthorityExternalJobOrderDetail";
import Inspections from "./pages/Inspections/Inspections";
import AuditLog from "./pages/AuditLog/AuditLog";

// ---------- Service Provider   ----------
import Users from "./pages/Users/Users";
import UserDetails from "./pages/Users/UserDetails";
import Roles from "./pages/Roles/Roles";
import CreateCustomRole from "./pages/Roles/CreateCustomRole";
import RoleDetails from "./pages/Roles/RoleDetails";
import EditRole from "./pages/Roles/EditRole";
import ServiceCategories from "./pages/ServiceCategories/ServiceCategories";
import ServiceOfferings from "./pages/ServiceOfferings/ServiceOfferings";
import ProviderRfqs from "./pages/Provider/ProviderRfqs";
import ProviderRfqDetail from "./pages/Provider/ProviderRfqDetail";
import ProviderJobOrders from "./pages/Provider/ProviderJobOrders";
import ProviderJobOrderDetail from "./pages/Provider/ProviderJobOrderDetail";
import GeographyManagement from "./pages/Geography/GeographyManagement";
import LinkedProviders from "./pages/Station/LinkedProviders";
import Operators from "./pages/Operators/Operators";

// ---------- Fuel Station (محطة الوقود) ----------
import Branches from "./pages/Branches/Branches";
import CreateBranch from "./pages/Branches/CreateBranch";
import BranchDetails from "./pages/Branches/BranchDetails";
import EditBranch from "./pages/Branches/EditBranch";
import BranchRequests from "./pages/BranchRequests/BranchRequests";
import CreateBranchRequest from "./pages/BranchRequests/CreateBranchRequest";
import BranchRequestDetails from "./pages/BranchRequests/BranchRequestDetails";
import InternalWorkOrders from "./pages/Station/InternalWorkOrders";
import InternalWorkOrdersReviewQueue from "./pages/Station/InternalWorkOrdersReviewQueue";
import InternalWorkOrderDetail from "./pages/Station/InternalWorkOrderDetail";
import InternalMaintenanceReports from "./pages/Station/InternalMaintenanceReports";
import WarehouseRequestDetail from "./pages/Warehouse/WarehouseRequestDetail";
import WarehouseInventory from "./pages/Warehouse/WarehouseInventory";
import WarehouseManagement from "./pages/Warehouse/WarehouseManagement";
import WarehouseDetail from "./pages/Warehouse/WarehouseDetail";
import FinalReportPage from "./pages/Reports/FinalReport";
import TaskDetail from "./pages/Tasks/TaskDetail";
import MyTasks from "./pages/Technician/MyTasks";
import WarehouseRequests from "./pages/Technician/WarehouseRequests";
import StationRequests from "./pages/Station/StationRequests";
import MaintenanceReports from "./pages/MaintenanceReports/MaintenanceReports";
import CreateMaintenanceReport from "./pages/MaintenanceReports/CreateMaintenanceReport";
import MaintenanceReportDetails from "./pages/MaintenanceReports/MaintenanceReportDetails";
import CreateMaintenanceRequest from "./pages/Station/CreateMaintenanceRequest";
import StationRequestDetail from "./pages/Station/StationRequestDetail";
import StationJobOrders from "./pages/Station/StationJobOrders";
import StationJobOrderDetail from "./pages/Station/StationJobOrderDetail";
import ExternalWorkReviewQueue from "./pages/Station/ExternalWorkReviewQueue";
import ProviderReviewQueue from "./pages/Provider/ProviderReviewQueue";

// ---------- Shared (مشترك: Authority + Service Provider) ----------
import Quotations from "./pages/Quotations/Quotations";
import QuotationDetail from "./pages/Quotations/QuotationDetail";
import Reconciliation from "./pages/Finance/Reconciliation";
import ReconciliationJob from "./pages/Finance/ReconciliationJob";

export const router = createHashRouter([
  {
    path: "/login",
    element: <Login />,
  },
  {
    path: "/register",
    element: <Register />,
  },
  {
    path: "/",
    element: (
      <ProtectedRoute>
        <Layout />
      </ProtectedRoute>
    ),
    errorElement: <RouteErrorBoundary />,
    children: [
      // ---------- Common (للجميع) ----------
      {
        index: true,
        element: <HomeRedirect />,
      },
      {
        path: "profile",
        element: <Profile />,
      },
      {
        path: "company",
        element: (
          <RouteAccessGuard pathKey="company">
            <CompanyProfile />
          </RouteAccessGuard>
        ),
      },
      {
        path: "notifications",
        element: <Notifications />,
      },
      {
        path: "dashboard",
        element: (
          <RouteAccessGuard pathKey="dashboard">
            <Dashboard />
          </RouteAccessGuard>
        ),
      },

      // ---------- Authority (هيئة) ----------
      {
        path: "organizations",
        element: (
          <RouteAccessGuard pathKey="organizations">
            <OrganizationsEntry />
          </RouteAccessGuard>
        ),
      },
      {
        path: "organizations/new",
        element: (
          <RouteAccessGuard pathKey="organizations/new">
            <CreateCompanyWizard />
          </RouteAccessGuard>
        ),
      },
      {
        path: "organizations/rejected",
        element: (
          <RouteAccessGuard pathKey="organizations/rejected">
            <OrganizationsRejected />
          </RouteAccessGuard>
        ),
      },
      {
        path: "organizations/:id",
        element: (
          <RouteAccessGuard pathKey="organizations/:id">
            <OrganizationDetailEntry />
          </RouteAccessGuard>
        ),
      },
      {
        path: "fuel-stations",
        element: (
          <RouteAccessGuard pathKey="fuel-stations">
            <FuelStations />
          </RouteAccessGuard>
        ),
      },
      {
        path: "fuel-stations/pending",
        element: (
          <RouteAccessGuard pathKey="fuel-stations/pending">
            <FuelStationsPending />
          </RouteAccessGuard>
        ),
      },
      {
        path: "fuel-stations/rejected",
        element: (
          <RouteAccessGuard pathKey="fuel-stations/rejected">
            <FuelStationsRejected />
          </RouteAccessGuard>
        ),
      },
      {
        path: "fuel-stations/:id",
        element: (
          <RouteAccessGuard pathKey="fuel-stations/:id">
            <OrganizationDetailEntry />
          </RouteAccessGuard>
        ),
      },
      {
        path: "onboarding",
        element: (
          <RouteAccessGuard pathKey="onboarding">
            <OnboardingPage />
          </RouteAccessGuard>
        ),
      },
      {
        path: "onboarding/:id",
        element: (
          <RouteAccessGuard pathKey="onboarding/:id">
            <OnboardingDetails />
          </RouteAccessGuard>
        ),
      },
      {
        path: "job-orders",
        element: (
          <RouteAccessGuard pathKey="job-orders">
            <JobOrders />
          </RouteAccessGuard>
        ),
      },
      {
        path: "job-orders/:id",
        element: (
          <RouteAccessGuard pathKey="job-orders/:id">
            <JobOrderDetails />
          </RouteAccessGuard>
        ),
      },
      {
        path: "external-job-orders",
        element: (
          <RouteAccessGuard pathKey="external-job-orders">
            <AuthorityExternalJobOrders />
          </RouteAccessGuard>
        ),
      },
      {
        path: "external-job-orders/:id",
        element: (
          <RouteAccessGuard pathKey="external-job-orders/:id">
            <AuthorityExternalJobOrderDetail />
          </RouteAccessGuard>
        ),
      },
      {
        path: "inspections",
        element: (
          <RouteAccessGuard pathKey="inspections">
            <Inspections />
          </RouteAccessGuard>
        ),
      },
      {
        path: "audit-log",
        element: (
          <RouteAccessGuard pathKey="audit-log">
            <AuditLog />
          </RouteAccessGuard>
        ),
      },

      // ---------- Service Provider (مزود الخدمة) ----------
      {
        path: "users",
        element: (
          <RouteAccessGuard pathKey="users">
            <Users />
          </RouteAccessGuard>
        ),
      },
      {
        path: "users/:id",
        element: (
          <RouteAccessGuard pathKey="users/:id">
            <UserDetails />
          </RouteAccessGuard>
        ),
      },
      {
        path: "roles",
        element: (
          <RouteAccessGuard pathKey="roles">
            <Roles />
          </RouteAccessGuard>
        ),
      },
      {
        path: "roles/create",
        element: (
          <RouteAccessGuard pathKey="roles/create">
            <CreateCustomRole />
          </RouteAccessGuard>
        ),
      },
      {
        path: "roles/:id",
        element: (
          <RouteAccessGuard pathKey="roles/:id">
            <RoleDetails />
          </RouteAccessGuard>
        ),
      },
      {
        path: "roles/:id/edit",
        element: (
          <RouteAccessGuard pathKey="roles/:id/edit">
            <EditRole />
          </RouteAccessGuard>
        ),
      },
      {
        path: "service-categories",
        element: (
          <RouteAccessGuard pathKey="service-categories">
            <ServiceCategories />
          </RouteAccessGuard>
        ),
      },
      {
        path: "service-offerings",
        element: (
          <RouteAccessGuard pathKey="service-offerings">
            <ServiceOfferings />
          </RouteAccessGuard>
        ),
      },
      {
        path: "operators",
        element: (
          <RouteAccessGuard pathKey="operators">
            <Operators />
          </RouteAccessGuard>
        ),
      },
      {
        path: "provider-rfqs",
        element: (
          <RouteAccessGuard pathKey="provider-rfqs">
            <ProviderRfqs />
          </RouteAccessGuard>
        ),
      },
      {
        path: "provider-rfqs/:id",
        element: (
          <RouteAccessGuard pathKey="provider-rfqs/:id">
            <ProviderRfqDetail />
          </RouteAccessGuard>
        ),
      },
      {
        path: "provider-job-orders",
        element: (
          <RouteAccessGuard pathKey="provider-job-orders">
            <ProviderJobOrders />
          </RouteAccessGuard>
        ),
      },
      {
        path: "provider-job-orders/:id",
        element: (
          <RouteAccessGuard pathKey="provider-job-orders/:id">
            <ProviderJobOrderDetail />
          </RouteAccessGuard>
        ),
      },
      {
        path: "locations",
        element: (
          <RouteAccessGuard pathKey="locations">
            <GeographyManagement />
          </RouteAccessGuard>
        ),
      },
      {
        path: "linked-providers",
        element: (
          <RouteAccessGuard pathKey="linked-providers">
            <LinkedProviders />
          </RouteAccessGuard>
        ),
      },

      // ---------- Assets (Fuel Station) ----------
      {
        path: "assets",
        element: (
          <RouteAccessGuard pathKey="assets">
            <Assets />
          </RouteAccessGuard>
        ),
      },
      {
        path: "assets/create",
        element: (
          <RouteAccessGuard pathKey="assets/create">
            <CreateAsset />
          </RouteAccessGuard>
        ),
      },
      {
        path: "assets/:id",
        element: (
          <RouteAccessGuard pathKey="assets/:id">
            <AssetDetails />
          </RouteAccessGuard>
        ),
      },
      {
        path: "assets/:id/edit",
        element: (
          <RouteAccessGuard pathKey="assets/:id/edit">
            <EditAsset />
          </RouteAccessGuard>
        ),
      },

      // ---------- Fuel Station (محطة الوقود) ----------
      {
        path: "branches",
        element: (
          <RouteAccessGuard pathKey="branches">
            <Branches />
          </RouteAccessGuard>
        ),
      },
      {
        path: "branches/create",
        element: (
          <RouteAccessGuard pathKey="branches/create">
            <CreateBranch />
          </RouteAccessGuard>
        ),
      },
      {
        path: "branches/:id",
        element: (
          <RouteAccessGuard pathKey="branches/:id">
            <BranchDetails />
          </RouteAccessGuard>
        ),
      },
      {
        path: "branches/:id/edit",
        element: (
          <RouteAccessGuard pathKey="branches/:id/edit">
            <EditBranch />
          </RouteAccessGuard>
        ),
      },
      {
        path: "branch-requests",
        element: (
          <RouteAccessGuard pathKey="branch-requests">
            <BranchRequests />
          </RouteAccessGuard>
        ),
      },
      {
        path: "branch-requests/create",
        element: (
          <RouteAccessGuard pathKey="branch-requests/create">
            <CreateBranchRequest />
          </RouteAccessGuard>
        ),
      },
      {
        path: "branch-requests/:id",
        element: (
          <RouteAccessGuard pathKey="branch-requests/:id">
            <BranchRequestDetails />
          </RouteAccessGuard>
        ),
      },
      {
        path: "my-tasks",
        element: (
          <RouteAccessGuard pathKey="my-tasks">
            <MyTasks />
          </RouteAccessGuard>
        ),
      },
      {
        path: "internal-tasks/:id",
        element: (
          <RouteAccessGuard pathKey="internal-tasks/:id">
            <TaskDetail />
          </RouteAccessGuard>
        ),
      },
      {
        path: "warehouse-requests/:id",
        element: (
          <RouteAccessGuard pathKey="warehouse-requests/:id">
            <WarehouseRequestDetail />
          </RouteAccessGuard>
        ),
      },
      {
        path: "reports/work-orders/:id",
        element: (
          <RouteAccessGuard pathKey="reports/work-orders/:id">
            <FinalReportPage root="workOrder" />
          </RouteAccessGuard>
        ),
      },
      {
        path: "reports/requests/:id",
        element: (
          <RouteAccessGuard pathKey="reports/requests/:id">
            <FinalReportPage root="stationRequest" />
          </RouteAccessGuard>
        ),
      },
      {
        path: "reports/jobs/:id",
        element: (
          <RouteAccessGuard pathKey="reports/jobs/:id">
            <FinalReportPage root="providerJob" />
          </RouteAccessGuard>
        ),
      },
      {
        path: "warehouses",
        element: (
          <RouteAccessGuard pathKey="warehouses">
            <WarehouseManagement />
          </RouteAccessGuard>
        ),
      },
      {
        path: "warehouses/:id",
        element: (
          <RouteAccessGuard pathKey="warehouses/:id">
            <WarehouseDetail />
          </RouteAccessGuard>
        ),
      },
      {
        path: "warehouse-inventory",
        element: (
          <RouteAccessGuard pathKey="warehouse-inventory">
            <WarehouseInventory />
          </RouteAccessGuard>
        ),
      },
      {
        path: "warehouse-requests",
        element: (
          <RouteAccessGuard pathKey="warehouse-requests">
            <WarehouseRequests />
          </RouteAccessGuard>
        ),
      },
      {
        path: "internal-work-orders",
        element: (
          <RouteAccessGuard pathKey="internal-work-orders">
            <InternalWorkOrders />
          </RouteAccessGuard>
        ),
      },
      {
        path: "internal-work-orders/review-queue",
        element: (
          <RouteAccessGuard pathKey="internal-work-orders/review-queue">
            <InternalWorkOrdersReviewQueue />
          </RouteAccessGuard>
        ),
      },
      {
        path: "internal-work-orders/reports",
        element: (
          <RouteAccessGuard pathKey="internal-work-orders/reports">
            <InternalMaintenanceReports />
          </RouteAccessGuard>
        ),
      },
      {
        path: "internal-work-orders/:id",
        element: (
          <RouteAccessGuard pathKey="internal-work-orders/:id">
            <InternalWorkOrderDetail />
          </RouteAccessGuard>
        ),
      },
      {
        path: "maintenance-reports",
        element: (
          <RouteAccessGuard pathKey="maintenance-reports">
            <MaintenanceReports />
          </RouteAccessGuard>
        ),
      },
      {
        path: "maintenance-reports/create",
        element: (
          <RouteAccessGuard pathKey="maintenance-reports/create">
            <CreateMaintenanceReport />
          </RouteAccessGuard>
        ),
      },
      {
        path: "maintenance-reports/:id",
        element: (
          <RouteAccessGuard pathKey="maintenance-reports/:id">
            <MaintenanceReportDetails />
          </RouteAccessGuard>
        ),
      },
      {
        path: "station-requests",
        element: (
          <RouteAccessGuard pathKey="station-requests">
            <StationRequests />
          </RouteAccessGuard>
        ),
      },
      {
        path: "station-requests/create",
        element: (
          <RouteAccessGuard pathKey="station-requests/create">
            <CreateMaintenanceRequest />
          </RouteAccessGuard>
        ),
      },
      {
        path: "station-requests/:id",
        element: (
          <RouteAccessGuard pathKey="station-requests/:id">
            <StationRequestDetail />
          </RouteAccessGuard>
        ),
      },
      {
        path: "station-job-orders",
        element: (
          <RouteAccessGuard pathKey="station-job-orders">
            <StationJobOrders />
          </RouteAccessGuard>
        ),
      },
      {
        path: "station-job-orders/:id",
        element: (
          <RouteAccessGuard pathKey="station-job-orders/:id">
            <StationJobOrderDetail />
          </RouteAccessGuard>
        ),
      },

      {
        path: "external-reviews/maintenance",
        element: (
          <RouteAccessGuard pathKey="external-reviews/maintenance">
            <ExternalWorkReviewQueue stage="maintenance" />
          </RouteAccessGuard>
        ),
      },
      {
        path: "external-reviews/operations",
        element: (
          <RouteAccessGuard pathKey="external-reviews/operations">
            <ExternalWorkReviewQueue stage="operations" />
          </RouteAccessGuard>
        ),
      },
      {
        path: "external-reviews/closure",
        element: (
          <RouteAccessGuard pathKey="external-reviews/closure">
            <ExternalWorkReviewQueue stage="closure" />
          </RouteAccessGuard>
        ),
      },
      {
        path: "provider-review-queue",
        element: (
          <RouteAccessGuard pathKey="provider-review-queue">
            <ProviderReviewQueue />
          </RouteAccessGuard>
        ),
      },

      // ---------- Shared (مشترك: Authority + Service Provider + Fuel Station) ----------
      {
        path: "finance/reconciliation",
        element: (
          <RouteAccessGuard pathKey="finance/reconciliation">
            <Reconciliation />
          </RouteAccessGuard>
        ),
      },
      {
        path: "finance/reconciliation/:id",
        element: (
          <RouteAccessGuard pathKey="finance/reconciliation/:id">
            <ReconciliationJob />
          </RouteAccessGuard>
        ),
      },
      {
        path: "quotations",
        element: (
          <RouteAccessGuard pathKey="quotations">
            <Quotations />
          </RouteAccessGuard>
        ),
      },
      {
        path: "quotations/:id",
        element: (
          <RouteAccessGuard pathKey="quotations/:id">
            <QuotationDetail />
          </RouteAccessGuard>
        ),
      },

      // ---------- Catch-all ----------
      {
        path: "*",
        element: <NotFound />,
      },
    ],
  },
]);
