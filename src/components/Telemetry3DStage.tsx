import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { ServiceRecord, ServiceStatus } from '../types';
import { STATUS_META } from '../utils/status';

interface Props {
  services: ServiceRecord[];
  onSelectService: (service: ServiceRecord) => void;
}

const STATUS_HEX: Record<ServiceStatus, number> = {
  operational: 0x10b981,
  degraded: 0xf59e0b,
  outage: 0xff4f5e,
  maintenance: 0x38bdf8,
  unknown: 0x94a3b8,
};

export function Telemetry3DStage({ services, onSelectService }: Props) {
  const mountRef = useRef<HTMLDivElement>(null);
  const onSelectRef = useRef(onSelectService);
  onSelectRef.current = onSelectService;

  const sceneSyncRef = useRef<((list: ServiceRecord[]) => void) | null>(null);
  const [hovered, setHovered] = useState<ServiceRecord | null>(null);
  const [webglOk, setWebglOk] = useState(true);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    } catch {
      setWebglOk(false);
      return;
    }

    const width = container.clientWidth || 560;
    const height = container.clientHeight || 300;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(44, width / height, 0.1, 100);
    camera.position.set(0, 0.35, 6.2);

    const ambient = new THREE.AmbientLight(0xdbeafe, 1.35);
    scene.add(ambient);

    const keyLight = new THREE.PointLight(0x38bdf8, 28, 24);
    keyLight.position.set(4.5, 4.2, 5.2);
    scene.add(keyLight);

    const warmLight = new THREE.PointLight(0xff6b3d, 22, 24);
    warmLight.position.set(-4.5, -3.2, 3.8);
    scene.add(warmLight);

    const root = new THREE.Group();
    scene.add(root);

    // Core faceted 3D sphere + wireframe shell
    const coreGeo = new THREE.IcosahedronGeometry(1.38, 2);
    const coreMat = new THREE.MeshPhysicalMaterial({
      color: 0x0f172a,
      emissive: 0x1e293b,
      roughness: 0.25,
      metalness: 0.55,
      clearcoat: 0.9,
      transparent: true,
      opacity: 0.92,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    root.add(coreMesh);

    const wireGeo = new THREE.WireframeGeometry(new THREE.IcosahedronGeometry(1.42, 2));
    const wireMat = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.26 });
    const wireMesh = new THREE.LineSegments(wireGeo, wireMat);
    root.add(wireMesh);

    // Orbital telemetry rings
    const ringGeo1 = new THREE.TorusGeometry(2.38, 0.014, 12, 96);
    const ringMat1 = new THREE.MeshBasicMaterial({ color: 0x60a5fa, transparent: true, opacity: 0.32 });
    const ring1 = new THREE.Mesh(ringGeo1, ringMat1);
    ring1.rotation.x = Math.PI * 0.42;
    ring1.rotation.y = Math.PI * 0.14;
    root.add(ring1);

    const ringGeo2 = new THREE.TorusGeometry(2.65, 0.011, 12, 96);
    const ringMat2 = new THREE.MeshBasicMaterial({ color: 0xff6b3d, transparent: true, opacity: 0.28 });
    const ring2 = new THREE.Mesh(ringGeo2, ringMat2);
    ring2.rotation.x = -Math.PI * 0.35;
    ring2.rotation.z = Math.PI * 0.22;
    root.add(ring2);

    const nodeGeo = new THREE.SphereGeometry(0.088, 16, 16);
    const nodeMeshes: THREE.Mesh[] = [];
    const nodeMaterials: THREE.MeshStandardMaterial[] = [];
    const nodeToService = new Map<THREE.Object3D, ServiceRecord>();
    const staticDisposables: Array<{ dispose: () => void }> = [
      coreGeo, coreMat, wireGeo, wireMat, ringGeo1, ringMat1, ringGeo2, ringMat2, nodeGeo,
    ];

    const syncNodes = (incoming: ServiceRecord[]) => {
      // Clear old node meshes cleanly without tearing down WebGLRenderer or resetting orbit rotation
      for (const m of nodeMeshes) root.remove(m);
      for (const mat of nodeMaterials) mat.dispose();
      nodeMeshes.length = 0;
      nodeMaterials.length = 0;
      nodeToService.clear();

      const list = incoming.slice(0, 260);
      const count = Math.max(list.length, 1);
      const goldenAngle = Math.PI * (3 - Math.sqrt(5));

      list.forEach((svc, i) => {
        const y = 1 - (i / Math.max(count - 1, 1)) * 2;
        const radiusAtY = Math.sqrt(Math.max(0, 1 - y * y));
        const theta = goldenAngle * i;
        const radius = svc.status === 'outage' || svc.status === 'degraded' ? 2.28 : 2.02;

        const x = Math.cos(theta) * radiusAtY * radius;
        const z = Math.sin(theta) * radiusAtY * radius;
        const posY = y * radius;

        const colorHex = STATUS_HEX[svc.status] ?? STATUS_HEX.unknown;
        const mat = new THREE.MeshStandardMaterial({
          color: colorHex,
          emissive: colorHex,
          emissiveIntensity: svc.status === 'outage' ? 1.15 : svc.status === 'degraded' ? 0.8 : 0.45,
          roughness: 0.2,
          metalness: 0.3,
        });
        nodeMaterials.push(mat);

        const node = new THREE.Mesh(nodeGeo, mat);
        node.position.set(x, posY, z);
        const baseScale = svc.status === 'outage' ? 1.45 : svc.status === 'degraded' ? 1.25 : 0.95;
        node.scale.setScalar(baseScale);
        node.userData = { baseScale, phase: i * 0.45, isIssue: svc.status === 'outage' || svc.status === 'degraded' };
        root.add(node);
        nodeMeshes.push(node);
        nodeToService.set(node, svc);
      });
    };

    sceneSyncRef.current = syncNodes;
    syncNodes(services);

    // Pointer interaction (orbit drag + raycast hover/click)
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2(-99, -99);
    let dragging = false;
    let moved = false;
    let prevX = 0;
    let prevY = 0;
    let velY = 0.0032;
    let velX = 0;

    const onPointerDown = (e: PointerEvent) => {
      dragging = true;
      moved = false;
      prevX = e.clientX;
      prevY = e.clientY;
      renderer.domElement.setPointerCapture(e.pointerId);
    };

    const onPointerMove = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      if (dragging) {
        const dx = e.clientX - prevX;
        const dy = e.clientY - prevY;
        if (Math.abs(dx) > 2 || Math.abs(dy) > 2) moved = true;
        root.rotation.y += dx * 0.008;
        root.rotation.x = Math.max(-1.1, Math.min(1.1, root.rotation.x + dy * 0.006));
        velY = dx * 0.0012;
        velX = dy * 0.0008;
        prevX = e.clientX;
        prevY = e.clientY;
        return;
      }

      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(nodeMeshes, false);
      if (hits.length > 0) {
        const svc = nodeToService.get(hits[0].object) || null;
        setHovered(svc);
        renderer.domElement.style.cursor = 'pointer';
      } else {
        setHovered(null);
        renderer.domElement.style.cursor = 'grab';
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!moved) {
        raycaster.setFromCamera(pointer, camera);
        const hits = raycaster.intersectObjects(nodeMeshes, false);
        if (hits.length > 0) {
          const svc = nodeToService.get(hits[0].object);
          if (svc) onSelectRef.current(svc);
        }
      }
      dragging = false;
      if (renderer.domElement.hasPointerCapture(e.pointerId)) {
        renderer.domElement.releasePointerCapture(e.pointerId);
      }
    };

    renderer.domElement.style.cursor = 'grab';
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const resizeObserver = new ResizeObserver(() => {
      const w = container.clientWidth || 560;
      const h = container.clientHeight || 300;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    });
    resizeObserver.observe(container);

    let frameId = 0;
    const clock = new THREE.Clock();

    const animate = () => {
      frameId = requestAnimationFrame(animate);
      if (document.hidden) return;
      const t = clock.getElapsedTime();

      if (!dragging) {
        root.rotation.y += velY;
        root.rotation.x = Math.max(-1.0, Math.min(1.0, root.rotation.x + velX));
        velY = velY * 0.96 + 0.0028 * 0.04;
        velX *= 0.92;
      }

      ring1.rotation.z = t * 0.14;
      ring2.rotation.y = -t * 0.18;

      for (const node of nodeMeshes) {
        const { baseScale, phase, isIssue } = node.userData as {
          baseScale: number;
          phase: number;
          isIssue: boolean;
        };
        if (isIssue) {
          const pulse = 1 + Math.sin(t * 4.2 + phase) * 0.22;
          node.scale.setScalar(baseScale * pulse);
        }
      }

      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(frameId);
      sceneSyncRef.current = null;
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      nodeMaterials.forEach((mat) => mat.dispose());
      staticDisposables.forEach((d) => d.dispose());
      renderer.dispose();
    };
  }, []);

  useEffect(() => {
    sceneSyncRef.current?.(services);
  }, [services]);

  const hoveredMeta = hovered ? STATUS_META[hovered.status] : null;

  return (
    <div className="viewport-3d-bay">
      {webglOk ? (
        <div ref={mountRef} className="viewport-3d-canvas" aria-label="Interactive 3D Infrastructure Constellation" />
      ) : (
        <div className="viewport-3d-fallback">
          <div className="fallback-orbit" />
          <div className="fallback-core">365</div>
        </div>
      )}

      <div className="viewport-3d-hud-top">
        <span className="hud-pill">
          <span className="hud-led" />
          3D LIVE CONSTELLATION · {services.length} NODES
        </span>
        <span className="hud-hint">Drag to orbit · Click any node</span>
      </div>

      {hovered && hoveredMeta && (
        <div className="viewport-3d-tooltip">
          <strong>{hovered.name}</strong>
          <span className={`status-badge ${hoveredMeta.badgeClass}`} style={{ padding: '2px 8px', fontSize: '0.68rem' }}>
            <span className="status-dot" />
            {hoveredMeta.label}
          </span>
          <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.7rem', opacity: 0.85 }}>
            {hovered.subServiceCounts.total} sub-services · {hovered.latencyMs}ms
          </span>
        </div>
      )}
    </div>
  );
}
