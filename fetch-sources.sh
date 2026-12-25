#!/bin/sh
# Download the open map data into sources/, which tools/ makes web/data/ from.
# Usage: ./fetch-sources.sh [west south east north]
# The four numbers are BOHUSLAN in tools/basemap.py, the area with a detailed coastline.
set -eu
mkdir -p sources && cd sources
natural_earth=https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson
for name in ne_10m_land ne_10m_lakes ne_10m_lakes_europe ne_10m_admin_0_boundary_lines_land \
  ne_50m_land ne_50m_lakes ne_50m_admin_0_boundary_lines_land; do
  curl -fsSLO "$natural_earth/$name.geojson"
done
geonames=https://download.geonames.org/export/dump
curl -fsSLO "$geonames/admin1CodesASCII.txt"
for name in SE cities15000; do
  curl -fsSLO "$geonames/$name.zip"
  unzip -qo "$name.zip" "$name.txt" && rm "$name.zip"
done
if [ $# -eq 4 ]; then
  rm -f coast.json
  for server in overpass-api.de overpass.private.coffee; do
    curl -fsSL -o coast.json "https://$server/api/interpreter" \
      --data-urlencode "data=[out:json][timeout:60];way[natural=coastline]($2,$1,$4,$3);out geom;" && break
  done
  [ -s coast.json ] || { echo "No coastline: both Overpass servers failed, try again later." >&2; exit 1; }
fi
ls -lh
