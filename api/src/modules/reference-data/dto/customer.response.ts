export interface VehicleResponse {
  id: string;
  vin: string;
  make: string;
  model: string;
}

/** No email: the API has no authentication in this release (A-02). */
export interface CustomerResponse {
  id: string;
  name: string;
  vehicles: VehicleResponse[];
}
