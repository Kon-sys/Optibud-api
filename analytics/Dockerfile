FROM apache/spark:3.5.8-scala2.12-java17-python3-ubuntu
USER root
RUN mkdir -p /opt/optibud-connector && python3 -c "import urllib.request; from pathlib import Path; artifacts=[('org/apache/spark','spark-sql-kafka-0-10_2.12','3.5.8'),('org/apache/spark','spark-token-provider-kafka-0-10_2.12','3.5.8'),('org/apache/kafka','kafka-clients','3.4.1'),('org/apache/commons','commons-pool2','2.11.1')]; [urllib.request.urlretrieve(f'https://repo.maven.apache.org/maven2/{group}/{name}/{version}/{name}-{version}.jar', Path('/opt/optibud-connector') / f'{name}-{version}.jar') for group,name,version in artifacts]"
COPY analytics/*.py /opt/optibud/
USER spark
