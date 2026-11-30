#!/bin/sh
# Downloads the Natural Earth GeoJSON files that world-atlas does not include
# (Spanish names, sea areas, populated places), pinned to release v5.1.2.
# Natural Earth is public domain: https://www.naturalearthdata.com/about/terms-of-use/
set -eu
cd "$(dirname "$0")"
mkdir -p sources
BASE="https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson"
for name in ne_50m_admin_0_countries ne_10m_geography_marine_polys ne_10m_populated_places_simple; do
  if [ ! -s "sources/$name.geojson" ]; then
    echo "Descargando $name"
    curl -fsSL -o "sources/$name.geojson" "$BASE/$name.geojson"
  fi
done
