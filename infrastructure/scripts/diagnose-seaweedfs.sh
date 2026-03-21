#!/bin/bash
# SeaweedFS Diagnostic Script
# Run on prod server: bash diagnose-seaweedfs.sh

echo "=== SeaweedFS Diagnostics ==="
echo "Date: $(date -u)"
echo ""

echo "--- Container Status ---"
docker ps -a --filter name=commune-seaweedfs --format 'Status={{.Status}} Created={{.CreatedAt}}'
echo ""

echo "--- Container Inspect (state + restarts + OOM) ---"
docker inspect commune-seaweedfs --format 'Running={{.State.Running}} OOMKilled={{.State.OOMKilled}} RestartCount={{.RestartCount}} StartedAt={{.State.StartedAt}}' 2>/dev/null || echo "Container not found"
echo ""

echo "--- Memory Usage ---"
docker stats commune-seaweedfs --no-stream --format 'MEM={{.MemUsage}} LIMIT={{.MemPerc}}' 2>/dev/null || echo "Cannot get stats"
echo ""

echo "--- Deploy Memory Limit ---"
docker inspect commune-seaweedfs --format '{{.HostConfig.Memory}}' 2>/dev/null || echo "N/A"
echo ""

echo "--- Disk Space (inside container /data) ---"
docker exec commune-seaweedfs df -h /data 2>/dev/null || echo "Cannot exec into container"
echo ""

echo "--- Networks ---"
docker inspect commune-seaweedfs --format '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}' 2>/dev/null
echo ""

echo "--- Port Checks (inside container) ---"
echo -n "Master 9333: "
docker exec commune-seaweedfs wget -q --spider -T 2 http://localhost:9333 2>/dev/null && echo "OK" || echo "FAIL"
echo -n "Filer  8888: "
docker exec commune-seaweedfs wget -q --spider -T 2 http://localhost:8888 2>/dev/null && echo "OK" || echo "FAIL"
echo -n "Volume 8080: "
docker exec commune-seaweedfs wget -q --spider -T 2 http://localhost:8080 2>/dev/null && echo "OK" || echo "FAIL"
echo -n "S3     8333: "
docker exec commune-seaweedfs wget -q --spider -T 2 http://localhost:8333 2>/dev/null && echo "OK" || echo "FAIL"
echo ""

echo "--- S3 Config (s3.json) ---"
docker exec commune-seaweedfs cat /etc/seaweedfs/s3.json 2>/dev/null || echo "s3.json not found"
echo ""

echo "--- Gateway S3 Env ---"
docker exec commune-gateway printenv | grep -i 's3' 2>/dev/null || echo "Cannot read gateway env"
echo ""

echo "--- Full Logs (last 50 lines) ---"
docker logs commune-seaweedfs --tail 50 2>&1
echo ""

echo "--- S3-related Log Lines ---"
docker logs commune-seaweedfs 2>&1 | grep -i "s3\|error\|panic\|OOM\|killed\|disk"
echo ""

echo "=== Done ==="
