// Bound parallel minification in the build process on high-core-count Windows PCs.
const os = require('node:os')
const cores = os.cpus().slice(0,2)
os.cpus = () => cores
os.availableParallelism = () => cores.length
