Para instalar as dependêncis use:
npm i --save

### Gravações de aula no Railway

O disco local do serviço Railway não é persistente entre deploys. Para manter as gravações:

1. Crie um Volume no serviço web e monte-o em `/data`.
2. Configure a variável de ambiente `RECORDINGS_DIR` com o valor `/data/recordings`.
3. Faça um novo deploy para que os próximos vídeos sejam gravados no Volume.

O player continua servindo os arquivos por uma rota autenticada. Gravações antigas só voltarão a funcionar se os arquivos ainda existirem ou puderem ser recuperados de um backup/Volume anterior; o banco de dados guarda o caminho, não o conteúdo do vídeo.
