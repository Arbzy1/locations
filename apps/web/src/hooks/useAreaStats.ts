import { useMemo } from 'react';
import { useAreaPoints, useGeoFile } from './useApi';
import {
  computeAreaStats,
  hasUkPoints,
  indexBoundaries,
  type AreaStats,
  type BoundaryFile,
  type CityRow,
  type Region,
} from '../lib/explorer/area-stats';
import { exploredSquares, type Explored } from '../lib/explorer/explored';

export type AreaStatsResult = {
  stats: AreaStats | null;
  /** Indexed shapes, for drawing visited areas on the map. */
  regions: { countries: Region[]; councils: Region[] } | null;
  pointCount: number;
  /** About-1 km squares you have stayed in, started or ended a journey in, or passed through. */
  explored: Explored | null;
  isError: boolean;
  retry: () => void;
};

/**
 * Countries, cities and UK areas for the signed-in history. Boundary files load once
 * and are cached; the matching runs in the browser (see lib/explorer/area-stats).
 */
export function useAreaStats(enabled = true): AreaStatsResult {
  const points = useAreaPoints(enabled);
  const countries = useGeoFile<BoundaryFile>('countries.json', enabled);
  // UK boundary files only download for histories that touch the UK box.
  const ukNeeded = points.data
    ? hasUkPoints(points.data.points, { ends: points.data.ends, passes: points.data.passes })
    : null;
  const ukEnabled = enabled && ukNeeded === true;
  const nations = useGeoFile<BoundaryFile>('uk-nations.json', ukEnabled);
  const counties = useGeoFile<BoundaryFile>('uk-counties.json', ukEnabled);
  const councils = useGeoFile<BoundaryFile>('uk-councils.json', ukEnabled);
  const cities = useGeoFile<CityRow[]>('cities.json', enabled);
  const queries = [points, countries, nations, counties, councils, cities];

  const indexed = useMemo(() => {
    if (!countries.data || ukNeeded === null) return null;
    if (ukNeeded && (!nations.data || !counties.data || !councils.data)) return null;
    return {
      countries: indexBoundaries(countries.data, 'continent'),
      nations: nations.data ? indexBoundaries(nations.data) : [],
      counties: counties.data ? indexBoundaries(counties.data) : [],
      councils: councils.data ? indexBoundaries(councils.data) : [],
    };
  }, [countries.data, nations.data, counties.data, councils.data, ukNeeded]);

  const stats = useMemo(() => {
    if (!points.data || !indexed || !cities.data) return null;
    return computeAreaStats(
      points.data.points,
      { ...indexed, cities: cities.data },
      { ends: points.data.ends, passes: points.data.passes },
    );
  }, [points.data, indexed, cities.data]);

  const explored = useMemo(
    () => (points.data ? exploredSquares(points.data.points, points.data.ends, points.data.passes) : null),
    [points.data],
  );

  return {
    stats,
    explored,
    regions: indexed ? { countries: indexed.countries, councils: indexed.councils } : null,
    pointCount: points.data?.points.length ?? 0,
    isError: queries.some((q) => q.isError),
    retry: () => queries.forEach((q) => void q.refetch()),
  };
}
