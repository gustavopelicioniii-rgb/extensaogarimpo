-- As funções novas não tinham preferências configuráveis em versões anteriores.
update extension_features set features = features - array[
 'adBreaks','thumbCompressor','commentFilter','sponsorship','communityActions',
 'studioInsights','profitCalculator','videoCardShot','analyticsShot','performanceShot',
 'timelineTools','commentAnalyzer','uploadSkip','highlightChannels'
 ], updated_at = now()
where id = 'default';
