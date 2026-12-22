/*
 * Склейка статичных мешей по материалам.
 * mergeGroupByMaterial — для процедурных пропов (плоские группы).
 * mergeSceneByMaterial — для загруженных glTF-моделей с вложенными узлами:
 * применяет мировые матрицы и собирает геометрию в один меш на материал.
 */
(function (PGS) {
  'use strict';

  function pushGeometry(bucket, geometry) {
    const pos = geometry.attributes.position;
    if (!pos) return;
    bucket.positions.push(pos.array);
    bucket.normals.push(geometry.attributes.normal ? geometry.attributes.normal.array : null);
    bucket.uvs.push(geometry.attributes.uv ? geometry.attributes.uv.array : null);
    bucket.vertexCount += pos.count;
  }

  function concatChunks(chunks, itemSize, allowMissing) {
    let total = 0;
    for (let i = 0; i < chunks.length; i += 1) total += chunks[i] ? chunks[i].length : 0;
    if (total === 0 && allowMissing) return null;
    const out = new Float32Array(total);
    let offset = 0;
    for (let i = 0; i < chunks.length; i += 1) {
      if (!chunks[i]) continue;
      out.set(chunks[i], offset);
      offset += chunks[i].length;
    }
    return out;
  }

  function finishBucket(bucket, material) {
    const positions = concatChunks(bucket.positions, 3, false);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const normals = concatChunks(bucket.normals, 3, true);
    if (normals) geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    const uvs = concatChunks(bucket.uvs, 2, true);
    if (uvs) geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    if (!normals) geo.computeVertexNormals();
    geo.computeBoundingSphere();
    geo.computeBoundingBox();
    const mesh = new THREE.Mesh(geo, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  // Процедурные группы: все меши — прямые дети с локальными матрицами.
  function mergeGroupByMaterial(group, castShadow) {
    group.updateMatrixWorld(true);
    const buckets = new Map();
    const meshes = group.children.filter((child) => child.isMesh);
    for (let i = 0; i < meshes.length; i += 1) {
      const mesh = meshes[i];
      const key = mesh.material.uuid;
      if (!buckets.has(key)) {
        buckets.set(key, { material: mesh.material, positions: [], normals: [], uvs: [], vertexCount: 0 });
      }
      const geo = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      mesh.updateMatrix();
      geo.applyMatrix4(mesh.matrix);
      pushGeometry(buckets.get(key), geo);
      geo.dispose();
      group.remove(mesh);
    }
    for (const bucket of buckets.values()) {
      const merged = finishBucket(bucket, bucket.material);
      merged.castShadow = castShadow !== false;
      group.add(merged);
    }
    return group;
  }

  const GETTERS = ['getX', 'getY', 'getZ', 'getW'];

  function normalizeScale(array) {
    if (array instanceof Int8Array) return 1 / 127;
    if (array instanceof Uint8Array) return 1 / 255;
    if (array instanceof Int16Array) return 1 / 32767;
    if (array instanceof Uint16Array) return 1 / 65535;
    if (array instanceof Uint32Array) return 1 / 4294967295;
    return 1;
  }

  // KHR_mesh_quantization + EXT_meshopt часто дают InterleavedBufferAttribute
  // с padding-компонентой (stride 4 при itemSize 3). Читаем только через getX/Y/Z,
  // разворачиваем normalized Int16/Int8 в обычный packed Float32.
  function extractFloatAttribute(attribute) {
    const count = attribute.count;
    const itemSize = attribute.itemSize;
    const out = new Float32Array(count * itemSize);
    const raw = attribute.isInterleavedBufferAttribute ? attribute.data.array : attribute.array;
    const scale = attribute.normalized ? normalizeScale(raw) : 1;
    const interleaved = Boolean(attribute.isInterleavedBufferAttribute);
    for (let i = 0; i < count; i += 1) {
      for (let k = 0; k < itemSize; k += 1) {
        const value = interleaved ? attribute[GETTERS[k]](i) : raw[i * itemSize + k];
        out[i * itemSize + k] = value * scale;
      }
    }
    return new THREE.BufferAttribute(out, itemSize, false);
  }

  function prepareGeometry(geometry) {
    const copy = geometry.clone();
    const keys = Object.keys(copy.attributes);
    for (let i = 0; i < keys.length; i += 1) {
      const attr = copy.attributes[keys[i]];
      copy.setAttribute(keys[i], extractFloatAttribute(attr));
    }
    const flat = copy.index ? copy.toNonIndexed() : copy;
    if (flat !== copy) copy.dispose();
    return flat;
  }

  // glTF-сцены: меши лежат в узлах с иерархией, поэтому берём matrixWorld.
  function mergeSceneByMaterial(root, materialFactory) {
    root.updateMatrixWorld(true);
    const buckets = new Map();
    root.traverse((object) => {
      if (!object.isMesh || !object.geometry || !object.geometry.attributes.position) return;
      const source = Array.isArray(object.material) ? object.material[0] : object.material;
      const name = (source && source.name) || 'default';
      if (!buckets.has(name)) {
        buckets.set(name, { source, positions: [], normals: [], uvs: [], vertexCount: 0 });
      }
      const geo = prepareGeometry(object.geometry);
      geo.applyMatrix4(object.matrixWorld);
      pushGeometry(buckets.get(name), geo);
      geo.dispose();
    });
    const group = new THREE.Group();
    for (const entry of buckets.entries()) {
      const name = entry[0];
      const bucket = entry[1];
      const material = materialFactory ? materialFactory(name, bucket.source) : bucket.source;
      if (!material) continue;
      group.add(finishBucket(bucket, material));
    }
    return group;
  }

  PGS.mergeGroupByMaterial = mergeGroupByMaterial;
  PGS.mergeSceneByMaterial = mergeSceneByMaterial;
})(window.PGS = window.PGS || {});
