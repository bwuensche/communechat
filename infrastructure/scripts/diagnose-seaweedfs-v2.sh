#!/bin/bash
# SeaweedFS Deep Diagnostic v2
# Run: bash diagnose-seaweedfs-v2.sh

echo "=========================================="
echo "SeaweedFS Deep Diagnostic v2"
echo "Date: $(date -u)"
echo "=========================================="

echo ""
echo "=== 1. IPTABLES DOCKER-USER CHAIN ==="
sudo iptables -L DOCKER-USER -n --line-numbers 2>/dev/null || echo "Cannot read iptables (need sudo)"

echo ""
echo "=== 2. ALL DOCKER NETWORKS ==="
docker network ls --format '{{.Name}} {{.Driver}} {{.ID}}'

echo ""
echo "=== 3. SEAWEEDFS CONTAINER STATE ==="
if docker ps -a --filter name=commune-seaweedfs --format '{{.ID}}' | grep -q .; then
    docker inspect commune-seaweedfs --format '
  Running:      {{.State.Running}}
  Status:       {{.State.Status}}
  OOMKilled:    {{.State.OOMKilled}}
  RestartCount: {{.RestartCount}}
  StartedAt:    {{.State.StartedAt}}
  Pid:          {{.State.Pid}}' 2>/dev/null
else
    echo "  Container does not exist"
fi

echo ""
echo "=== 4. PROCESS CHECK INSIDE CONTAINER ==="
docker exec commune-seaweedfs ps aux 2>/dev/null || echo "  Cannot exec (container not running?)"

echo ""
echo "=== 5. NETWORK INTERFACES INSIDE CONTAINER ==="
docker exec commune-seaweedfs cat /proc/net/tcp 2>/dev/null | head -20 || echo "  Cannot read"
echo ""
echo "  Listening ports (from /proc/net/tcp, hex port → decimal):"
docker exec commune-seaweedfs sh -c '
    cat /proc/net/tcp 2>/dev/null | awk "NR>1 {split(\$2,a,\":\"); port=strtonum(\"0x\"a[2]); if(\$4==\"0A\") print \"  LISTEN \" port}"
' 2>/dev/null || echo "  Cannot determine"

echo ""
echo "=== 6. PORT CONNECTIVITY (localhost) ==="
for port in 9333 19333 8080 18080 8888 18888 8333; do
    echo -n "  Port $port: "
    docker exec commune-seaweedfs sh -c "wget -q --spider -T 2 http://localhost:$port 2>/dev/null" && echo "OK" || echo "FAIL"
done

echo ""
echo "=== 7. FULL CONTAINER LOGS ==="
docker logs commune-seaweedfs 2>&1

echo ""
echo "=== 8. DOCKER COMPOSE SEAWEEDFS CONFIG ==="
cd /opt/commune/infrastructure/docker 2>/dev/null
docker compose -f docker-compose.prod.yml --env-file .env.prod config 2>/dev/null | sed -n '/seaweedfs:/,/^  [a-z]/p' || echo "Cannot read compose config"

echo ""
echo "=== 9. SEAWEEDFS IMAGE VERSION ==="
docker inspect commune-seaweedfs --format '{{.Config.Image}}' 2>/dev/null || echo "N/A"
docker exec commune-seaweedfs /usr/bin/weed version 2>/dev/null || echo "Cannot get weed version"

echo ""
echo "=== 10. HOST DOCKER VERSION & KERNEL ==="
docker version --format 'Client: {{.Client.Version}} Server: {{.Server.Version}}'
uname -r

echo ""
echo "=== 11. LOOPBACK TRAFFIC TEST ==="
echo "  Testing if container can reach its own loopback..."
docker exec commune-seaweedfs sh -c 'wget -q -O /dev/null -T 2 http://127.0.0.1:9333 2>&1' && echo "  127.0.0.1:9333 OK" || echo "  127.0.0.1:9333 FAIL"
docker exec commune-seaweedfs sh -c 'wget -q -O /dev/null -T 2 http://0.0.0.0:9333 2>&1' && echo "  0.0.0.0:9333 OK" || echo "  0.0.0.0:9333 FAIL"

echo ""
echo "=== 12. CONTAINER IP & DNS ==="
docker exec commune-seaweedfs sh -c 'hostname -i 2>/dev/null; cat /etc/hosts' 2>/dev/null || echo "Cannot read"

echo ""
echo "=== 13. DMESG OOM/KILLED (last 20 relevant lines) ==="
sudo dmesg -T 2>/dev/null | grep -iE "oom|killed|seaweed|docker" | tail -20 || echo "Cannot read dmesg"

echo ""
echo "=========================================="
echo "Done"
echo "=========================================="
