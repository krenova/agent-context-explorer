# Agent Context Explorer: build the static site with Node, then serve it with nginx.
# The app runs entirely in the browser, so the image holds only static files: no backend, no secrets.
#
#   docker build -t agent-context-explorer .
#   docker run -d -p 8080:80 --name ace agent-context-explorer
#
# To serve it under a sub-folder (e.g. https://example.com/explorer/), build with
#   docker build --build-arg BASE_PATH=/explorer/ -t agent-context-explorer .
# and route that path to the container in your reverse proxy.

FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ARG BASE_PATH=/
ENV BASE_PATH=$BASE_PATH
RUN npm run build
# Files copied from public/ keep their permissions from the source folder (cloud-synced folders such as
# OneDrive can make them readable by the owner only), and nginx would then answer 403. Make everything readable.
RUN chmod -R a+rX dist

FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=3s CMD wget -q -O /dev/null http://127.0.0.1/ || exit 1
