import type {
  IncidentRecord,
  OrderRecord,
  ShipmentRecord,
  ShipmentStatus,
} from '../types';
import type {
  LogisticsMissionRecord,
  ProofOfDeliveryData,
  VehicleRecord,
} from './logisticsEngine';
import { requestData } from './catalogApi';

export interface LogisticsTrackingEvent {
  id: string;
  timestamp: string;
  actorName: string;
  action: string;
  description: string;
}

export interface ShipmentTrackingResult {
  shipment: ShipmentRecord;
  events: LogisticsTrackingEvent[];
}

export const logisticsApi = {
  listMissions(): Promise<LogisticsMissionRecord[]> {
    return requestData('/api/v1/logistics/missions');
  },

  listShipments(): Promise<ShipmentRecord[]> {
    return requestData('/api/v1/logistics/shipments');
  },

  listIncidents(): Promise<IncidentRecord[]> {
    return requestData('/api/v1/logistics/incidents');
  },

  listVehicles(): Promise<VehicleRecord[]> {
    return requestData('/api/v1/logistics/vehicles');
  },

  getShipmentTracking(shipmentId: string): Promise<ShipmentTrackingResult> {
    return requestData(`/api/v1/logistics/shipments/${encodeURIComponent(shipmentId)}/tracking`);
  },

  respondToMission(
    missionId: string,
    accept: boolean,
    rejectionReason?: string
  ): Promise<{ updatedMission: LogisticsMissionRecord; createdShipment?: ShipmentRecord }> {
    return requestData(`/api/v1/logistics/missions/${encodeURIComponent(missionId)}/respond`, {
      method: 'PUT',
      body: JSON.stringify({ accept, rejectionReason }),
    });
  },

  updateShipmentStatus(
    shipmentId: string,
    nextStatus: ShipmentStatus,
    reason?: string
  ): Promise<ShipmentRecord> {
    return requestData(`/api/v1/logistics/shipments/${encodeURIComponent(shipmentId)}/status`, {
      method: 'PUT',
      body: JSON.stringify({ nextStatus, reason }),
    });
  },

  reportIncident(
    payload: Pick<IncidentRecord, 'shipmentId' | 'title' | 'description' | 'severity'>
  ): Promise<IncidentRecord> {
    return requestData('/api/v1/logistics/incidents', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  submitProofOfDelivery(
    shipmentId: string,
    proof: Omit<ProofOfDeliveryData, 'shipmentId'>
  ): Promise<{
    updatedShipment: ShipmentRecord;
    updatedOrder: OrderRecord;
    podCertifiedRecord: ProofOfDeliveryData;
  }> {
    return requestData(`/api/v1/logistics/shipments/${encodeURIComponent(shipmentId)}/pod`, {
      method: 'POST',
      body: JSON.stringify({ ...proof, shipmentId }),
    });
  },

  resolveIncident(incidentId: string, resolutionNotes: string): Promise<IncidentRecord> {
    return requestData(`/api/v1/logistics/incidents/${encodeURIComponent(incidentId)}/resolve`, {
      method: 'PUT',
      body: JSON.stringify({ resolutionNotes }),
    });
  },
};
