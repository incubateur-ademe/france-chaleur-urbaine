import { useCallback, useRef, useState } from 'react';

import type { Point } from '@/types/Point';

type Coordinates = { Latitude?: number | null; Longitude?: number | null };
export const hasCoordinates = <T extends Coordinates>(demand: T): demand is T & { Latitude: number; Longitude: number } =>
  demand.Latitude != null && demand.Longitude != null;

export function useDemandMap<T extends Coordinates>() {
  const [mapCenterLocation, setMapCenterLocation] = useState<{ center: Point; zoom: number; flyTo?: boolean }>();
  const [filteredDemands, setFilteredDemands] = useState<T[]>([]);
  const skipRecenter = useRef(false);
  const onTableFiltersChange = useCallback((rows: T[]) => {
    setFilteredDemands(rows);
    const first = rows.find(hasCoordinates);
    if (first && !skipRecenter.current) {
      setMapCenterLocation({ center: [first.Longitude, first.Latitude], flyTo: true, zoom: 8 });
    }
    skipRecenter.current = false;
  }, []);
  return { filteredDemands, mapCenterLocation, onTableFiltersChange, setMapCenterLocation, skipRecenter };
}
