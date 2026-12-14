'use strict'

// One transparent surface shared by the course, practice and tournament views.
// Keep pose sampling independent of the graphics backend and device frame rate.
function swingGPU() {
  const canvas = document.createElement('canvas')
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: true,
    powerPreference: 'low-power',
    failIfMajorPerformanceCaveat: true,
  })
  if (!gl) return null
  const info = gl.getExtension('WEBGL_debug_renderer_info')
  if (
    info &&
    /SwiftShader|llvmpipe|software rasterizer/i.test(gl.getParameter(info.UNMASKED_RENDERER_WEBGL))
  )
    return null
  const size = 1024
  const vertex = `#version 300 es
    layout(location=0) in vec3 point;
    layout(location=1) in vec3 normal;
    layout(location=2) in vec3 color;
    uniform vec3 right,up,eye;
    uniform vec4 view;
    uniform bool fromSun;
    uniform mat3 sun;
    out vec3 tint,n,shadow;
    void main() {
      tint=color;
      n=normal;
      vec3 lightSpace=sun*(point-vec3(0.,110.,0.))/175.;
      shadow=lightSpace*.5+.5;
      vec2 xy=vec2(dot(point,right),dot(point,up))*view.xy+view.zw;
      gl_Position=vec4(fromSun?lightSpace:vec3(xy,-dot(point,eye)/350.),1.);
    }`
  const fragment = `#version 300 es
    precision highp float;
    precision highp sampler2DShadow;
    in vec3 tint,n,shadow;
    uniform sampler2DShadow depth;
    uniform vec3 eye,light;
    out vec4 frag;
    void main(){
      vec3 N=normalize(n);
      if(dot(N,eye)<0.) N=-N;
      float facing=max(dot(N,eye),0.);
      float direct=dot(N,light);
      float bias=(.6+1.5*(1.-abs(direct)))/350.;
      float open=texture(depth,vec3(shadow.xy,shadow.z-bias));
      float band=smoothstep(-.075,.07,direct)*open;
      float diffuse=max(direct,0.)*open;
      // Ivory light, cool skylight and a warm rim along the sunlit side.
      vec3 shade=vec3(.51,.655,.695)+.07*N.y;
      if(tint.r-tint.b>.20) shade=vec3(.75,.61,.54)+.10*N.y;
      vec3 day=vec3(.87,.89,.90)+vec3(.22,.16,.10)*diffuse;
      vec3 lit=tint*mix(shade,day,band);
      float edge=pow(max(1.-facing,0.),3.);
      float glint=pow(max(0.,dot(N,normalize(eye+light))),27.)*open;
      float rim=edge*max(0.,direct+.32)*open;
      lit+=vec3(1.,.94,.77)*(.085*glint+.36*rim);
      lit+=vec3(.024,.04,.05)*(1.-band)*max(0.,N.y);
      frag=vec4(lit,1.);
    }`
  function program(frag) {
    const program = gl.createProgram()
    for (const [type, text] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, frag],
    ]) {
      const sh = gl.createShader(type)
      gl.shaderSource(sh, text)
      gl.compileShader(sh)
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(sh))
      gl.attachShader(program, sh)
      gl.deleteShader(sh)
    }
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program))
    const locations = { program }
    for (const key of ['sun', 'light', 'fromSun', 'right', 'up', 'eye', 'view'])
      locations[key] = gl.getUniformLocation(program, key)
    return locations
  }
  const lit = program(fragment)
  const shadow = program('#version 300 es\nvoid main(){}')
  const { unit, cross, Y } = SwingMesh
  const light = unit([0.12, 0.81, 0.57]),
    across = unit(cross(Y, light)),
    above = cross(light, across)
  const sun = across.flatMap((v, i) => [v, above[i], -light[i]])
  for (const stage of [shadow, lit]) {
    gl.useProgram(stage.program)
    gl.uniform1i(stage.fromSun, stage === shadow)
    gl.uniformMatrix3fv(stage.sun, false, sun)
  }
  gl.uniform3fv(lit.light, light)
  const target = gl.createFramebuffer()
  gl.bindFramebuffer(gl.FRAMEBUFFER, target)
  const map = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, map)
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, size, size)
  for (const [param, value] of [
    [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
    [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
    [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE],
  ])
    gl.texParameteri(gl.TEXTURE_2D, param, value)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, map, 0)
  gl.drawBuffers([gl.NONE])
  gl.readBuffer(gl.NONE)
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) return null
  gl.enable(gl.DEPTH_TEST)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer())
  for (let i = 0; i < 3; i++) {
    gl.enableVertexAttribArray(i)
    gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 36, i * 12)
  }
  return (mesh, camera, w, h) => {
    if (gl.isContextLost()) return null
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.DYNAMIC_DRAW, 0, mesh.count * 9)
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.DYNAMIC_DRAW, 0, mesh.length)
    gl.useProgram(shadow.program)
    gl.bindTexture(gl.TEXTURE_2D, null)
    gl.bindFramebuffer(gl.FRAMEBUFFER, target)
    gl.viewport(0, 0, size, size)
    gl.clear(gl.DEPTH_BUFFER_BIT)
    gl.enable(gl.POLYGON_OFFSET_FILL)
    gl.polygonOffset(1.5, 1)
    gl.drawElements(gl.TRIANGLES, mesh.length, gl.UNSIGNED_SHORT, 0)
    gl.disable(gl.POLYGON_OFFSET_FILL)
    gl.useProgram(lit.program)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.bindTexture(gl.TEXTURE_2D, map)
    gl.viewport(0, 0, w, h)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    const { right, up, eye, scale, x, y } = camera
    gl.uniform3fv(lit.right, right)
    gl.uniform3fv(lit.up, up)
    gl.uniform3fv(lit.eye, eye)
    gl.uniform4f(lit.view, (2 * scale) / w, (2 * scale) / h, (2 * x) / w - 1, 1 - (2 * y) / h)
    gl.drawElements(gl.TRIANGLES, mesh.length, gl.UNSIGNED_SHORT, 0)
    return canvas
  }
}
